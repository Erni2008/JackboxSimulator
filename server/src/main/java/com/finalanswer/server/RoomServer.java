package com.finalanswer.server;

import com.finalanswer.protocol.Protocol;
import com.finalanswer.server.rooms.RoomService;
import com.finalanswer.server.transport.*;
import io.javalin.Javalin;
import io.javalin.http.Context;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;

/** Single process/port for the existing HTTP room API, browser assets and authorized WebSockets. */
public final class RoomServer implements AutoCloseable {
    private final RoomService rooms;
    private final Javalin app;
    private final Map<String,SocketPeer> peers=new ConcurrentHashMap<>();
    // Connection limits: defaults suit the host's own computer; a cloud server raises them (SERVER_MAX_PEERS etc.).
    // Per-IP limits matter in the cloud: a whole party behind one Wi-Fi shares one public IP.
    private static final int MAX_PEERS=limit("server.maxPeers","SERVER_MAX_PEERS",512), MAX_PEERS_PER_IP=limit("server.maxPeersPerIp","SERVER_MAX_PEERS_PER_IP",32),
        UPGRADE_BURST=limit("server.upgradeBurst","SERVER_UPGRADE_BURST",20);
    private static final double UPGRADE_RATE=limit("server.upgradePerSecond","SERVER_UPGRADE_PER_SECOND",1);
    private static int limit(String property,String env,int fallback){try{return Math.max(1,Integer.parseInt(System.getProperty(property,System.getenv().getOrDefault(env,String.valueOf(fallback)))));}catch(NumberFormatException e){return fallback;}}
    private final RateLimit limits=new RateLimit();
    private final ScheduledExecutorService scheduler=Executors.newSingleThreadScheduledExecutor();
    private final ServerConfig config;
    private boolean closed;

    public RoomServer(ServerConfig config) {
        this(config,new RoomService(RoomService.monotonicTime(),config.maxRooms(),config.publicUrl()));
    }
    public RoomServer(ServerConfig config,RoomService rooms) {
        this.config=config;
        this.rooms=rooms;
        app=Javalin.create(c->{
            c.http.maxRequestSize=8192;
            c.jetty.modifyWebSocketServletFactory(factory->{
                factory.setMaxTextMessageSize(Protocol.MAX_MESSAGE_BYTES);
                factory.setMaxBinaryMessageSize(1);
                factory.setIdleTimeout(Duration.ofSeconds(35));
            });
            // static files: heavy, rarely changing assets (textures, models, fonts) are cached by the phone for a day,
            // everything else revalidates by ETag on each load (code, pages, voice lines)
            c.staticFiles.add(sf->{sf.hostedPath="/";sf.directory="/web";sf.location=io.javalin.http.staticfiles.Location.CLASSPATH;sf.headers=java.util.Map.of();});
            if(Boolean.getBoolean("lastcommand.dev"))LastCommandDevRoutes.install(c,rooms);
            c.routes.before(ctx->{
                ctx.header("X-Content-Type-Options","nosniff");
                { String pth=ctx.path(); ctx.header("Cache-Control",pth.matches(".*/(textures|models|fonts)/.*")?"public, max-age=86400":"no-cache"); }
                ctx.header("Referrer-Policy","no-referrer");
                ctx.header("X-Frame-Options","DENY");ctx.header("Cross-Origin-Opener-Policy","same-origin");ctx.header("Cross-Origin-Resource-Policy","same-origin");
                ctx.header("Permissions-Policy","camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()");
                if(config.publicUrl().startsWith("https://"))ctx.header("Strict-Transport-Security","max-age=31536000; includeSubDomains");
                ctx.header("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
                // THE BROKEN ELEVATOR: GLTFLoader hands embedded textures over as blob: URLs; the film-grain overlay is a data: SVG
                if(ctx.path().startsWith("/broken-elevator-manual")||ctx.path().startsWith("/hell-cage-host")||ctx.path().startsWith("/race"))ctx.header("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob: data:; connect-src 'self' blob: ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
                if(Boolean.getBoolean("lastcommand.dev")&&ctx.path().startsWith("/last-command-3d"))ctx.header("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self' blob: ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
                if(!config.allowsOrigin(ctx.header("Origin"),ctx.header("Host"))) throw new RoomService.Failure(403,"ORIGIN_NOT_ALLOWED");
                if(ctx.path().startsWith("/rooms")) {
                    ctx.contentType("application/json; charset=utf-8").header("Cache-Control","no-store");
                    if(!Boolean.getBoolean("race.qa")&&!ctx.path().endsWith("/cage")&&!ctx.path().endsWith("/rare-minds/monitor")&&!ctx.path().endsWith("/race")&&!limits.allow("http:"+ip(ctx),80,2))throw new RoomService.Failure(429,"RATE_LIMITED");
                }
            });
            c.routes.get("/health",ctx->ctx.contentType("application/json").result("{\"status\":\"ok\",\"protocol\":1,\"lastCommand\":{\"engine\":\"race\",\"solo\":true,\"debug\":"+com.finalanswer.server.rooms.LastCommandSession.DEBUG+"}}"));
            c.routes.post("/rooms",ctx->{
                if(!Boolean.getBoolean("race.qa")&&!limits.allow("create:"+ip(ctx),6,.1))throw new RoomService.Failure(429,"RATE_LIMITED");
                ctx.status(201).result(rooms.create(form(ctx)));
            });
            // Smart autocomplete over the general dictionary: never knows the question, never returns rarity or validity
            c.routes.get("/suggest",ctx->{
                // two buckets: bursts of fast typing (40, 15/s), and a long term budget (600, 2/s) so the dictionary
                // cannot be scraped slowly; repeated refusals are logged as suspicious activity
                if(!Boolean.getBoolean("race.qa")&&(!limits.allow("suggest:"+ip(ctx),40,15)||!limits.allow("suggestLong:"+ip(ctx),600,2))){suspicious(ip(ctx),"suggest rate");throw new RoomService.Failure(429,"RATE_LIMITED");}
                if(ctx.queryParam("q")!=null&&ctx.queryParam("q").length()>com.finalanswer.server.rarity.SmartAutocomplete.MAX_QUERY*3)throw new RoomService.Failure(400,"QUERY_TOO_LONG");
                String q=ctx.queryParam("q"),lang="ru".equals(ctx.queryParam("lang"))?"ru":"en";
                var done=com.finalanswer.server.rarity.GeneratedBank.autocomplete().complete(q,lang);
                var items=new ArrayList<Map<String,Object>>();
                // minimal payload: what to display, never an id, a score, validity or rarity
                for(var s:done.items()){Map<String,Object> m=new LinkedHashMap<>();m.put("label",s.label());if(!s.matched().equalsIgnoreCase(s.label()))m.put("via",s.matched());m.put("fix",s.kind().ordinal()>=3);items.add(m);}
                Map<String,Object> out=new LinkedHashMap<>();out.put("q",done.query());out.put("ghost",done.ghost());out.put("exact",!done.items().isEmpty()&&done.items().get(0).kind()==com.finalanswer.server.rarity.SmartAutocomplete.Kind.EXACT);out.put("items",items);
                ctx.contentType("application/json; charset=utf-8").header("Cache-Control","no-store").result(new com.google.gson.Gson().toJson(out));
            });
            // WORLD playground for the developer (-Dworld.dev=true, refused in production): it reveals validity and rarity
            if(Boolean.getBoolean("world.dev")){
                c.routes.get("/dev/world/next",ctx->ctx.contentType("application/json; charset=utf-8").result(new com.google.gson.Gson().toJson(com.finalanswer.server.rarity.WorldPlayground.next())));
                c.routes.get("/dev/world/check",ctx->ctx.contentType("application/json; charset=utf-8").result(new com.google.gson.Gson().toJson(com.finalanswer.server.rarity.WorldPlayground.check(ctx.queryParam("id"),ctx.queryParam("text")))));
                c.routes.get("/dev/world/top",ctx->ctx.contentType("application/json; charset=utf-8").result(new com.google.gson.Gson().toJson(com.finalanswer.server.rarity.WorldPlayground.top(ctx.queryParam("id")))));
            }
            c.routes.get("/qa/rooms",ctx->ctx.contentType("application/json").result(rooms.qaRooms()));
            c.routes.get("/rooms/{code}",ctx->ctx.result(rooms.view(ctx.pathParam("code"))));
            c.routes.get("/rooms/{code}/race",ctx->ctx.result(rooms.raceView(ctx.pathParam("code"),ctx.header("X-Host-Token"),"1".equals(ctx.queryParam("close")))));
            // RARE MINDS private host monitor: token in a header (never in the URL), polled a few times a second
            c.routes.get("/rooms/{code}/rare-minds/monitor",ctx->ctx.result(rooms.rareMindsMonitor(ctx.pathParam("code"),ctx.header("X-Host-Token"))));
            c.routes.get("/rooms/{code}/cage",ctx->ctx.result(rooms.cageView(ctx.pathParam("code"),ctx.header("X-Host-Token"))));
            c.routes.post("/rooms/{code}/join",ctx->{
                if(!Boolean.getBoolean("race.qa")&&!limits.allow("join:"+ip(ctx),15,.25))throw new RoomService.Failure(429,"RATE_LIMITED");
                ctx.result(rooms.join(ctx.pathParam("code"),form(ctx)));
            });
            c.routes.post("/rooms/{code}/heartbeat",ctx->ctx.result(rooms.heartbeat(ctx.pathParam("code"),required(ctx,"token"))));
            c.routes.post("/rooms/{code}/reroll",ctx->ctx.result(rooms.reroll(ctx.pathParam("code"),form(ctx))));
            c.routes.post("/rooms/{code}/leave",ctx->{rooms.leave(ctx.pathParam("code"),required(ctx,"token"));ctx.result("{}");});
            c.routes.wsBeforeUpgrade("/ws",ctx->{
                if(!config.allowsOrigin(ctx.header("Origin"),ctx.header("Host")))throw new RoomService.Failure(403,"ORIGIN_NOT_ALLOWED");
                String ip=ip(ctx);
                if(peers.size()>=MAX_PEERS||peers.values().stream().filter(p->p.ip().equals(ip)).count()>=MAX_PEERS_PER_IP
                    ||!limits.allow("upgrade:"+ip,UPGRADE_BURST,UPGRADE_RATE))throw new RoomService.Failure(429,"TOO_MANY_CONNECTIONS");
                ctx.attribute("peerIp",ip);
            });
            c.routes.ws("/ws",ws->{
                ws.onConnect(ctx->{
                    SocketPeer peer=new SocketPeer(ctx.sessionId,ctx.attribute("peerIp"),ctx.session);
                    synchronized(peers) {
                        if(peers.size()>=MAX_PEERS || peers.values().stream().filter(p->p.ip().equals(peer.ip())).count()>=MAX_PEERS_PER_IP) {
                            peer.close(1013,"TOO_MANY_CONNECTIONS");return;
                        }
                        peers.put(peer.id(),peer);
                    }
                    peer.send(Protocol.event("CONNECTED","",Map.of("protocolVersion",Protocol.VERSION)));
                });
                ws.onMessage(ctx->{
                    SocketPeer peer=peers.get(ctx.sessionId); if(peer==null)return;
                    String requestId="",type="ERROR";
                    try {
                        if(!limits.allow("ws:"+peer.id(),30,6)) throw new RoomService.Failure(429,"RATE_LIMITED");
                        var message=Protocol.decode(ctx.message()); requestId=message.requestId();
                        if(message.type().startsWith("SYSTEM_BREACH_"))type="SYSTEM_BREACH_ACTION_REJECTED";
                        if(message.type().startsWith("CURSED_")||message.type().equals("START_CURSED_BOXES"))type="CURSED_ACTION_REJECTED";
                        if(message.type().equals("SUBMIT_ANSWER"))type="ANSWER_REJECTED";
                        if(message.type().startsWith("RM_"))type="RARE_MINDS_REJECTED";
                        if(message.type().startsWith("TOD_"))type="THINK_OR_DIE_REJECTED";
                        if(message.type().equals("SUBMIT_SUSPICION"))type="SUSPICION_REJECTED";
                        if(message.type().equals("SUBMIT_CLUE"))type="CLUE_REJECTED";
                        if(message.type().equals("SUBMIT_FINAL_VOTE"))type="FINAL_VOTE_REJECTED";
                        if(Set.of("START_IMPOSTOR","REPLAY_IMPOSTOR","IMPOSTOR_RETURN_TO_LOBBY","UPDATE_IMPOSTOR_SETTINGS").contains(message.type()))type="IMPOSTOR_ACTION_REJECTED";
                        if(message.type().equals("AUTH")) {
                            if(peer.authenticated)throw new RoomService.Failure(409,"ALREADY_AUTHENTICATED");
                            rooms.attach(Protocol.string(message.payload(),"roomCode"),Protocol.string(message.payload(),"token"),peer,requestId);
                            peer.authenticated=true;
                        } else rooms.command(peer,message);
                    } catch(RoomService.Failure error) {
                        peer.send(Protocol.event(type,requestId,Map.of("code",error.getMessage())));
                    } catch(IllegalArgumentException|IllegalStateException error) {
                        peer.send(Protocol.event(type,requestId,Map.of("code","INVALID_MESSAGE")));
                    } catch(Exception error) {
                        peer.send(Protocol.event("ERROR",requestId,Map.of("code","SERVER_ERROR")));
                    }
                });
                ws.onBinaryMessage(ctx->ctx.closeSession(1003,"TEXT_ONLY"));
                ws.onClose(ctx->{peers.remove(ctx.sessionId);rooms.detach(ctx.sessionId);});
                ws.onError(ctx->{peers.remove(ctx.sessionId);rooms.detach(ctx.sessionId);ctx.closeSession(1011,"CONNECTION_LOST");});
            });
            c.routes.exception(RoomService.Failure.class,(e,ctx)->ctx.status(e.status).contentType("application/json").result(Protocol.JSON.toJson(Map.of("error",e.getMessage()))));
            c.routes.exception(io.javalin.http.HttpResponseException.class,(e,ctx)->ctx.status(e.getStatus()).contentType("application/json").result(Protocol.JSON.toJson(Map.of("error","INVALID_HTTP_REQUEST"))));
            c.routes.exception(Exception.class,(e,ctx)->ctx.status(500).contentType("application/json").result("{\"error\":\"SERVER_ERROR\"}"));
        });
    }
    /** Test and developer switches (bots, rate limits off, live file routes) must never reach players. */
    static void refuseDevSwitchesInProduction(){
        boolean prod="production".equals(System.getProperty("server.environment",System.getenv().getOrDefault("SERVER_ENV","development")));
        for(String k:new String[]{"race.qa","lastcommand.dev","world.dev"})if(Boolean.getBoolean(k)){
            if(prod)throw new IllegalStateException("-D"+k+" is a developer switch and is refused in production");
            System.err.println("[security] developer switch "+k+" is ON: rate limits and QA routes are relaxed. Never use it for real players.");}
    }
    public RoomServer start() {
        refuseDevSwitchesInProduction();
        app.start(config.host(),config.port());
        scheduler.scheduleAtFixedRate(()->{
            try {
                rooms.tick();
                for(SocketPeer peer:peers.values())if(!peer.authenticated&&System.nanoTime()-peer.connectedAt>5_000_000_000L)peer.close(4004,"AUTH_TIMEOUT");
            } catch(Exception e) {System.err.println("Room tick failed: "+e.getClass().getSimpleName());}
        },25,25,TimeUnit.MILLISECONDS);
        return this;
    }
    public int port(){return app.port();}
    /** at most one log line per IP and reason a minute: enough to spot scraping or flooding, cheap under attack */
    private final java.util.concurrent.ConcurrentHashMap<String,Long> suspiciousLogged=new java.util.concurrent.ConcurrentHashMap<>();
    private void suspicious(String ip,String reason){long now=System.currentTimeMillis();String k=ip+"|"+reason;Long last=suspiciousLogged.get(k);
        if(last==null||now-last>60_000){suspiciousLogged.put(k,now);if(suspiciousLogged.size()>10_000)suspiciousLogged.clear();
            System.out.println("[security] suspicious "+reason+" from "+(ip.length()>6?ip.substring(0,ip.length()-3)+"***":"***"));}}
    private String ip(Context ctx) {
        String remote=ctx.req().getRemoteAddr();
        if(!config.trustedProxy().isEmpty()&&remote.equals(config.trustedProxy())) {
            String forwarded=ctx.header("X-Forwarded-For");
            if(forwarded!=null&&forwarded.length()<256)return forwarded.split(",")[0].strip();
        }
        return remote;
    }
    private static Map<String,String> form(Context ctx) {
        Map<String,String> result=new HashMap<>();
        ctx.formParamMap().forEach((key,values)->{if(values.size()!=1)throw new RoomService.Failure(400,"INVALID_REQUEST");result.put(key,values.get(0));});
        return result;
    }
    private static String required(Context ctx,String name) {String value=ctx.formParam(name);if(value==null)throw new RoomService.Failure(400,"INVALID_REQUEST");return value;}
    @Override public synchronized void close() {if(closed)return;closed=true;rooms.shutdown();scheduler.shutdownNow();app.stop();}
    public static void main(String[] args) {
        var server=new RoomServer(ServerConfig.load(args)).start();
        Runtime.getRuntime().addShutdownHook(new Thread(server::close));
        System.out.println("Final Answer HTTP + WebSocket listening on port "+server.port());
    }
}
