package com.finalanswer.server.rooms;

import com.finalanswer.protocol.Protocol;
import com.finalanswer.protocol.Protocol.*;
import com.finalanswer.server.game.GameSession;
import com.finalanswer.server.game.CursedBoxesSession;
import com.finalanswer.server.game.ImpostorSession;
import com.finalanswer.server.game.WordSource;
import com.finalanswer.server.game.systembreach.*;
import com.erni.finalanswer.gameplay.systembreach.*;
import com.finalanswer.server.transport.Peer;
import com.google.gson.*;
import java.security.*;
import java.util.*;
import java.util.function.LongSupplier;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/** One authoritative registry. Membership, phase changes, deadlines and submissions share a lock. */
public final class RoomService {
    /** Nicknames are short so they fit over the characters on the shared screen. */
    public static final int MAX_NICKNAME=10;
    private static final String ALPHABET="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    private static final List<String> CHARACTERS=List.of("skeleton","ghost","zombie","dracula","pumpkin","plague_doctor","voodoo","puppeteer");
    private static final Set<String> MODES=Set.of("standard","deadline","every_man_for_himself","trust_no_one","house_rules");
    private final SecureRandom random=new SecureRandom();
    private final Map<String,Room> rooms=new HashMap<>();
    private final Map<String,Binding> bindings=new HashMap<>();
    private final LongSupplier time;
    private final int maxRooms;
    private final String publicUrl;
    private final EndPolicy endPolicy;
    private final WordSource impostorWords;
    /** Results last long enough for the host's ceremony: winners are introduced, then the last place turns into a ghost. */
    private final SystemBreachConfig breachConfig=withCeremony(SystemBreachConfig.configured());
    private static SystemBreachConfig withCeremony(SystemBreachConfig c){var k=com.erni.finalanswer.gameplay.systembreach.SystemBreachConfig.Parameter.RESULTS_MS;return c.get(k)==new SystemBreachConfig().get(k)?c.with(k,24000):c;}
    /** false only in tests and fixtures that need a named character; the live game always deals characters at random */
    public boolean randomCharacters=true;
    public RoomService() { this(monotonicTime(),1000,""); }
    public RoomService(LongSupplier time,int maxRooms,String publicUrl) { this(time,maxRooms,publicUrl,EndPolicy.TIME_ONLY); }
    /** Server-selected policy; players cannot choose it in protocol messages. */
    public RoomService(LongSupplier time,int maxRooms,String publicUrl,EndPolicy endPolicy) {
        this(time,maxRooms,publicUrl,endPolicy,WordSource.configured());
    }
    public RoomService(LongSupplier time,int maxRooms,String publicUrl,EndPolicy endPolicy,WordSource words) {
        this.impostorWords=Objects.requireNonNull(words);
        this.time=time; this.maxRooms=maxRooms; this.publicUrl=publicUrl; this.endPolicy=Objects.requireNonNull(endPolicy);
    }
    public static LongSupplier monotonicTime() {
        long epoch=System.currentTimeMillis(), origin=System.nanoTime();
        return () -> epoch+(System.nanoTime()-origin)/1_000_000;
    }
    public synchronized String create(Map<String,String> data) {
        tick();
        if(rooms.size()>=maxRooms) throw new Failure(503,"SERVER_FULL");
        String name=text(data.get("name"),40,"INVALID_ROOM_NAME");
        int max=integer(data.getOrDefault("maxPlayers","4"),2,8,"INVALID_PLAYER_LIMIT");
        int questions=integer(data.getOrDefault("questionCount","5"),1,12,"INVALID_QUESTION_COUNT");
        String mode=data.getOrDefault("gameMode","standard");
        if(!MODES.contains(mode)) throw new Failure(400,"INVALID_GAME_MODE");
        String password=data.getOrDefault("password","");
        if(password.length()>64) throw new Failure(400,"INVALID_PASSWORD");
        byte[] salt=new byte[16]; random.nextBytes(salt);
        Room room=new Room(code(),name,max,mode,questions,salt,password.isEmpty()?null:hash(password,salt));
        room.host=new Member("Host",true,token(),now());
        rooms.put(room.code,room);
        return json(snapshot(room,room.host,true));
    }
    /** Local development entry point; never registered by the production RoomServer. */
    public synchronized String lastCommandDevelopment(String code,String name,long seed,String scenario) {
        if(code.isBlank()){
            JsonObject created=JsonParser.parseString(create(Map.of("name","THE_LAST_COMMAND_DEV","maxPlayers","8"))).getAsJsonObject();
            Room room=find(created.get("code").getAsString());room.lastCommand=new LastCommandSession(seed);room.lastCommand.development=true;room.lastCommand.classic=scenario.equals("classic");
            JsonObject action=new JsonObject();for(var e:Map.of("roomCode",room.code,"sessionId",room.lastCommand.id,"element","CODE_PANEL","action",(scenario.equals("campaign")||scenario.equals("classic"))?"PREPARE_GAME":"TEST_ROUND","value",(scenario.equals("campaign")||scenario.equals("classic"))?"":scenario).entrySet())action.addProperty(e.getKey(),e.getValue());
            room.lastCommand.action(room.host.id,true,UUID.randomUUID().toString(),action,now());
            return json(snapshot(room,room.host,true));
        }
        Room room=find(code);if(room.lastCommand==null&&room.cards==null||!room.lastCommand.development)throw new Failure(409,"NOT_DEV_ROOM");
        return joinInternal(code,Map.of("name",name),true);
    }
    public synchronized String join(String code,Map<String,String> data) {return joinInternal(code,data,false);}
    private String joinInternal(String code,Map<String,String> data,boolean developmentJoin) {
        Room room=find(code);
        if(room.game!=null || room.impostor!=null || room.cursed!=null || (room.lastCommand!=null&&!developmentJoin||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null)) throw new Failure(409,"GAME_ALREADY_STARTED");
        String name=text(data.get("name"),MAX_NICKNAME,"INVALID_NICKNAME");
        String password=data.getOrDefault("password","");
        if(password.length()>64 || room.passwordHash!=null&&!MessageDigest.isEqual(room.passwordHash,hash(password,room.salt)))
            throw new Failure(403,"INVALID_PASSWORD");
        if(room.members.size()>=room.maxPlayers) throw new Failure(409,"ROOM_IS_FULL");
        if(room.members.values().stream().anyMatch(m->m.name.equalsIgnoreCase(name))) throw new Failure(409,"NICKNAME_IN_USE");
        // characters are dealt at random (they will carry different abilities): a phone's own choice is ignored
        Set<String> taken=new HashSet<>();room.members.values().forEach(m->taken.add(m.characterId));
        List<String> free=new ArrayList<>(CHARACTERS.stream().filter(c->!taken.contains(c)).toList());
        if(free.isEmpty())throw new Failure(409,"ROOM_IS_FULL");
        String character=free.get(random.nextInt(free.size()));
        String asked=data.getOrDefault("characterId","");
        if(!randomCharacters&&!asked.isEmpty()){ // test fixtures only: a named seat
            if(!CHARACTERS.contains(asked))throw new Failure(400,"INVALID_CHARACTER");
            if(taken.contains(asked))throw new Failure(409,"CHARACTER_IN_USE");
            character=asked;
        }
        Member member=new Member(name,false,token(),now());
        member.characterId=character;
        room.members.put(member.token,member);
        broadcast(room,"PLAYER_JOINED");
        return json(snapshot(room,member,true));
    }
    public synchronized String heartbeat(String code,String token) {
        Room room=find(code); Member member=authenticate(room,token);
        member.seen=now(); return json(snapshot(room,member,true));
    }
    /** QA only: codes of the open rooms, newest first (test bots find the room the host just made). */
    public synchronized String qaRooms(){if(!Boolean.getBoolean("race.qa"))throw new Failure(404,"NOT_FOUND");return json(rooms.values().stream().sorted(Comparator.comparingLong((Room r)->-r.createdAt)).map(r->r.code).toList());}
    public synchronized String view(String code) { return json(snapshot(find(code),null,false)); }
    public synchronized String reroll(String code,Map<String,String> data) {
        Room room=find(code); Member host=authenticate(room,data.getOrDefault("token","")); requireHost(host);
        if(room.game!=null || room.impostor!=null || room.cursed!=null || (room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null) || !room.members.isEmpty()) throw new Failure(409,"ROOM_NOT_EMPTY");
        // Generate while the old code is still reserved, so reroll always changes it.
        String replacement=code();
        rooms.remove(room.code); room.code=replacement; rooms.put(room.code,room); host.seen=now();
        broadcast(room,"ROOM_UPDATED"); return json(snapshot(room,host,true));
    }
    public synchronized void leave(String code,String token) {
        Room room=find(code); Member member=authenticate(room,token);
        if(member.host) { closeRoom(room,"HOST_CLOSED_ROOM"); return; }
        disconnectMember(member,"PLAYER_LEFT");
        if(room.game==null && room.impostor==null && room.cursed==null&&room.breach==null) room.members.remove(member.token);
        else member.left=true;
        broadcast(room,"PLAYER_LEFT");
    }
    public synchronized void attach(String code,String token,Peer peer,String requestId) {
        if(bindings.containsKey(peer.id())) throw new Failure(409,"ALREADY_AUTHENTICATED");
        Room room=find(code); Member member=authenticate(room,token);
        if(member.left) throw new Failure(403,"SESSION_ENDED");
        boolean reconnect=member.everConnected;
        if(member.peer!=null) {
            Peer previous=member.peer;
            bindings.remove(previous.id()); previous.close(4001,"SESSION_REPLACED");
        }
        member.peer=peer; member.seen=now(); member.everConnected=true;
        bindings.put(peer.id(),new Binding(room,member));
        broadcast(room,reconnect?"PLAYER_RECONNECTED":"ROOM_UPDATED");
        peer.send(Protocol.event("AUTHENTICATED",requestId,snapshot(room,member,false)));
    }
    public synchronized void detach(String peerId) {
        Binding binding=bindings.remove(peerId);
        if(binding==null || binding.member.peer==null || !binding.member.peer.id().equals(peerId)) return;
        binding.member.peer=null; binding.member.seen=now();
        if(binding.room.lastCommand!=null)binding.room.lastCommand.disconnect(binding.member.id,now());
        if(binding.member.host&&binding.room.cursed!=null)binding.room.cursed.ready(false,now());
        broadcast(binding.room,"PLAYER_LEFT");
    }
    public synchronized void command(Peer peer,Message message) {
        Binding b=bindings.get(peer.id());
        if(b==null || b.member.peer!=peer) throw new Failure(403,"AUTH_REQUIRED");
        Room room=b.room; Member member=b.member; member.seen=now();
        tickRoom(room);
        JsonObject data=message.payload();
        String suppliedCode=Protocol.string(data,"roomCode");
        if(!suppliedCode.isEmpty() && !room.code.equals(suppliedCode)) throw new Failure(409,"WRONG_ROOM");
        if(message.type().equals("PING") || message.type().equals("SYNC")) {
            peer.send(Protocol.event("STATE",message.requestId(),snapshot(room,member,false))); return;
        }
        if(message.type().equals("LEAVE_ROOM")) { leave(room.code,member.token); return; }
        if(message.type().equals("SET_LANGUAGE")){ requireHost(member); String lang=Protocol.string(data,"language"); if(!Set.of("en","ru").contains(lang))throw new Failure(400,"INVALID_LANGUAGE"); if(!lang.equals(room.language)){room.language=lang;broadcast(room,"LANGUAGE_CHANGED");} reply(peer,room,member,message); return; }
        if(message.type().startsWith("SYSTEM_BREACH_")){systemBreachCommand(room,member,peer,message);return;}
        // QA only: pretend a mode was played and skipped to its end, so the round results can be watched without playing it
        if(message.type().equals("QA_SKIP_MODE")&&Boolean.getBoolean("race.qa")){requireHost(member);String mode=data.has("mode")?Protocol.string(data,"mode"):"race";
            List<Member> ps=new ArrayList<>(room.members.values().stream().filter(m->!m.host&&!m.left).toList());Collections.shuffle(ps,random);Map<String,Integer> pts=new HashMap<>();
            for(int i=0;i<ps.size();i++)pts.put(ps.get(i).id,i==ps.size()-1&&ps.size()>3?ModeScoring.OUT:ModeScoring.place(i+1)*(data.has("scale")?data.get("scale").getAsInt():1));
            award(room,pts);publishSummary(room,pts,mode);reply(peer,room,member,message);return;}
        if(message.type().equals("QA_SET_ALIVE")&&Boolean.getBoolean("race.qa")){requireHost(member);String id=Protocol.string(data,"id");for(Member m:room.members.values())if(m.id.equals(id))m.alive=data.get("alive").getAsBoolean();broadcast(room,"ROOM_UPDATED");reply(peer,room,member,message);return;}
        if(message.type().equals("RACE_STATE")){raceState(room,member,data);return;}
        if(message.type().equals("RACE_SPARK")){
            var rs=room.raceSession;if(rs==null||member.host)throw new Failure(409,"NO_RACE");
            String r=rs.pickup(member.id,message.requestId(),now());
            if(r.equals("OK")){System.out.println("[race] spark revive "+member.name);raceRelay(room,true);}
            peer.send(Protocol.event("RACE_SPARK_RESULT",message.requestId(),Map.of("result",r)));return;
        }
        if(message.type().equals("CROC_PRESS")){
            if(room.croc==null||!room.webGameId.equals(Protocol.string(data,"sessionId")))
                throw new Failure(409,"STALE_CROC_MATCH");
            int seq=integer(Protocol.string(data,"seq"),0,64,"INVALID_CROC_MOVE");
            int tooth=integer(Protocol.string(data,"tooth"),0,7,"INVALID_CROC_MOVE");
            room.croc.press(member.id,seq,tooth,now());
            crocodileMoved(room);reply(peer,room,member,message);return;
        }
        if(message.type().equals("CLOSE_WEB_GAME")){requireHost(member);if(room.croc!=null)closeCroc(room);else if(!room.webGameId.isEmpty()){room.webGame="";room.webGameId="";room.race.clear();room.raceSession=null;room.lobbyId=UUID.randomUUID().toString();broadcast(room,"WEB_GAME_CLOSED");}reply(peer,room,member,message);return;}
        if(room.croc!=null)throw new Failure(409,"CROC_IN_PROGRESS");
        if(message.type().equals("SOULS_REVIVE")){
            if(member.host||member.left)throw new Failure(403,"NOT_A_PLAYER");
            if(member.alive||member.revivalPending)throw new Failure(409,"NOT_A_GHOST");
            if(!room.souls.spend(member.id,com.finalanswer.server.economy.SoulsPrices.REVIVAL,"REVIVAL","revive/"+member.id+"/"+message.requestId()))throw new Failure(409,"NOT_ENOUGH_SOULS");
            member.revivalPending=true;applyRevivals(room);broadcast(room,"SOULS_UPDATED");reply(peer,room,member,message);return;
        }
        if(room.breach!=null)throw new Failure(409,"SYSTEM_BREACH_IN_PROGRESS");
        if(message.type().equals("FORMULA_START")||message.type().equals("FORMULA_ACTION")){formulaCommand(room,member,peer,message);return;}
        if(message.type().equals("BOMB_START")||message.type().equals("BOMB_ACTION")){bombCommand(room,member,peer,message);return;}
        if(message.type().equals("CAGE_REPORT")){cageReport(room,member,peer,message);return;}
        if(message.type().equals("PRESSURE_START")||message.type().equals("PRESSURE_ACTION")){pressureCommand(room,member,peer,message);return;}
        if(message.type().equals("OPEN_WEB_GAME")){
            requireHost(member);String id=Protocol.string(data,"game");
            if(id.equals("crocodile")){
                openCroc(room,Protocol.string(data,"sessionId"));
                reply(peer,room,member,message);return;
            }
            if(!Set.of("broken-elevator","race").contains(id))throw new Failure(400,"INVALID_WEB_GAME");
            if(id.equals("race")){
                int map=data.has("map")?data.get("map").getAsInt():1+random.nextInt(4);if(map<1||map>5)throw new Failure(400,"INVALID_RACE_MAP");
                room.raceMap=map;room.raceSeed=1+random.nextInt(999_999_999);
                room.race.clear();room.raceScored=false;room.raceEndedAt=0;room.webGameAt=now();
                var formats=new ArrayList<>(List.of(RaceSession.Format.values()));if(map==4)formats.retainAll(RaceSession.CRYPT_OK);
                if(map==5)formats.retainAll(List.of(RaceSession.Format.DEATH_RUN));
                RaceSession.Format fmt;try{fmt=data.has("format")?RaceSession.Format.valueOf(Protocol.string(data,"format")):formats.get(random.nextInt(formats.size()));}catch(RuntimeException e){throw new Failure(400,"INVALID_RACE_FORMAT");}
                room.raceStart=now()+(map==5?10_000:12_000+RaceSession.introDuration(fmt)); // load allowance + measured speech + countdown
                if(!formats.contains(fmt))throw new Failure(400,"RACE_FORMAT_NOT_SUPPORTED_ON_MAP");
                List<Map.Entry<String,Boolean>> roster=new ArrayList<>();for(Member m:room.members.values())if(!m.left)roster.add(Map.entry(m.id,m.alive));
                if(Boolean.getBoolean("race.qa")&&data.has("startInMs"))room.raceStart=now()+data.get("startInMs").getAsLong();
                room.raceSession=new RaceSession(fmt,map,room.raceStart,roster,random);
                if(Boolean.getBoolean("race.qa")){var rs=room.raceSession;if(data.has("limitMs"))rs.qaLimit(data.get("limitMs").getAsLong());if(data.has("sparkInMs")){rs.sparkPlanned=rs.players.values().stream().anyMatch(q->q.ghostAtStart);rs.sparkAt=room.raceStart+data.get("sparkInMs").getAsLong();}}
                room.webGame=id;room.webGameId=UUID.randomUUID().toString();System.out.println("[race] open room="+room.code+" map="+map+" seed="+room.raceSeed);
                broadcast(room,"WEB_GAME_OPENED");reply(peer,room,member,message);return;
            }
            if(data.has("difficulty")){String d=Protocol.string(data,"difficulty");if(!Set.of("EASY","NORMAL","HARD").contains(d))throw new Failure(400,"INVALID_DIFFICULTY");room.difficulty=com.erni.finalanswer.gameplay.elevator.Difficulty.valueOf(d);}
            room.pressure.clear();room.formula.clear();room.bomb.clear();room.webGameAt=now();room.shift=new com.erni.finalanswer.gameplay.elevator.CageShift(room.difficulty,room.members.values().stream().filter(m->!m.left).map(m->m.id).toList(),random.nextLong(),now(),Boolean.getBoolean("race.qa")&&data.has("bomb")&&data.get("bomb").getAsBoolean()||room.bombBag.draw(random)); /* QA runs may force the bomb shift */ for(var m:room.members.values()){m.elevatorRepairs=0;m.elevatorPenalties=0;m.cageKind="";m.cageTask=0;m.cageFailAt=0;}
            room.webGame=id;room.webGameId=UUID.randomUUID().toString();broadcast(room,"WEB_GAME_OPENED");reply(peer,room,member,message);return;
        }
        if(Set.of("START_LAST_COMMAND","LAST_COMMAND_ACTION","END_LAST_COMMAND").contains(message.type())){lastCommandCommand(room,member,peer,message);return;}
        if(Set.of("START_CARDS","CARDS_DRAW","CARDS_SHUFFLE","CARDS_VOTE","END_CARDS").contains(message.type())){cardsCommand(room,member,peer,message);return;}
        if(Set.of("START_FORGOTTEN_ROOM","ROOM_SUBMIT","END_FORGOTTEN_ROOM").contains(message.type())){forgottenCommand(room,member,peer,message);return;}
        if(Set.of("START_FINAL_SECOND","FS_START","FS_STOP","END_FINAL_SECOND").contains(message.type())){finalSecondCommand(room,member,peer,message);return;}
        if(Set.of("START_RARE_MINDS","RM_DRAFT","RM_SUBMIT","END_RARE_MINDS").contains(message.type())){rareMindsCommand(room,member,peer,message);return;}
        if(Set.of("START_THINK_OR_DIE","TOD_SUBMIT","TOD_VOTE","TOD_TYPING","END_THINK_OR_DIE").contains(message.type())){thinkOrDieCommand(room,member,peer,message);return;}
        if(room.cards!=null)throw new Failure(409,"CARDS_IN_PROGRESS");
        if(room.forgotten!=null)throw new Failure(409,"FORGOTTEN_ROOM_IN_PROGRESS");
        if(room.lastCommand!=null)throw new Failure(409,"LAST_COMMAND_IN_PROGRESS");
        if(message.type().startsWith("CURSED_") || message.type().equals("START_CURSED_BOXES")){
            cursedCommand(room,member,peer,message);return;
        }
        if(message.type().equals("UPDATE_IMPOSTOR_SETTINGS")) {
            requireHost(member);
            if(room.game!=null || room.impostor!=null || room.cursed!=null || (room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null))throw new Failure(409,"SETTINGS_LOCKED");
            if(!data.keySet().equals(Set.of("roomCode","sessionId","settings")) || suppliedCode.isBlank()
                    || !room.lobbyId.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_IMPOSTOR_SESSION");
            try {
                if(!data.get("settings").isJsonObject())throw new IllegalArgumentException();
                var settings=data.getAsJsonObject("settings");
                if(!settings.keySet().equals(Set.of("roundCount","discussionSeconds","votingSeconds","clueSeconds","wordCategory","soundEnabled","visualEffectsEnabled","reducedMotion")))throw new IllegalArgumentException();
                for(String key:List.of("roundCount","discussionSeconds","votingSeconds","clueSeconds")){
                    var number=settings.get(key);if(!number.isJsonPrimitive()||!number.getAsJsonPrimitive().isNumber()||!number.getAsString().matches("[0-9]{1,3}"))throw new IllegalArgumentException();
                }
                for(String key:List.of("soundEnabled","visualEffectsEnabled","reducedMotion"))if(!settings.get(key).isJsonPrimitive()||!settings.getAsJsonPrimitive(key).isBoolean())throw new IllegalArgumentException();
                if(!settings.get("wordCategory").isJsonPrimitive()||!settings.getAsJsonPrimitive("wordCategory").isString())throw new IllegalArgumentException();
                var next=Protocol.JSON.fromJson(settings,com.erni.finalanswer.gameplay.impostor.ImpostorSettings.class);
                room.impostorSettings=next;
            } catch(RuntimeException invalid){throw new Failure(400,"INVALID_IMPOSTOR_SETTINGS");}
            broadcast(room,"IMPOSTOR_SETTINGS_UPDATED");reply(peer,room,member,message);return;
        }
        if(Set.of("START_IMPOSTOR","REPLAY_IMPOSTOR","IMPOSTOR_RETURN_TO_LOBBY").contains(message.type())) {
            requireHost(member);
            boolean start=message.type().equals("START_IMPOSTOR");
            Set<String> keys=data.keySet();
            if(!(keys.equals(Set.of("roomCode","sessionId")) || start && keys.equals(Set.of("roomCode","sessionId","participantIds")))
                || suppliedCode.isBlank() || Protocol.string(data,"sessionId").isBlank())throw new Failure(400,"INVALID_IMPOSTOR_ACTION");
            String expected=room.impostor==null?room.lobbyId:room.impostor.id;
            if(!expected.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_IMPOSTOR_SESSION");
            if(start){
                if(room.game!=null || room.cursed!=null || room.impostor!=null && room.impostor.phase()!=com.erni.finalanswer.gameplay.impostor.ImpostorPhase.REPLAY_PREPARATION)
                    throw new Failure(409,"INVALID_PHASE");
                List<String> roster=room.impostor==null?room.impostorRoster:new ArrayList<>(room.impostor.participants());
                if(data.has("participantIds")){
                    if(room.impostor!=null)throw new Failure(409,"INVALID_PHASE");
                    JsonElement ids=data.get("participantIds");if(!ids.isJsonArray())throw new Failure(400,"INVALID_IMPOSTOR_PARTICIPANTS");
                    roster=new ArrayList<>();for(JsonElement value:ids.getAsJsonArray()){
                        if(!value.isJsonPrimitive() || !value.getAsJsonPrimitive().isString())throw new Failure(400,"INVALID_IMPOSTOR_PARTICIPANTS");
                        roster.add(value.getAsString());
                    }
                }
                validateImpostorRoster(room,roster);
                var session=room.impostor==null?new ImpostorSession(room.id,roster,room.impostorSettings):room.impostor;
                session.begin(impostorWords.forLanguage(room.language),random,now());room.impostor=session;room.impostorRoster=List.copyOf(roster);
                broadcast(room,"IMPOSTOR_STARTED");
            }else{
                if(room.impostor==null || room.impostor.phase()!=com.erni.finalanswer.gameplay.impostor.ImpostorPhase.RESULT)throw new Failure(409,"INVALID_PHASE");
                var roster=new ArrayList<>(room.impostor.participants());room.impostor.close();
                room.impostorRoster=List.copyOf(roster);room.lobbyId=UUID.randomUUID().toString();
                if(message.type().equals("REPLAY_IMPOSTOR")){
                    room.impostor=new ImpostorSession(room.id,roster,room.impostorSettings);room.impostor.prepareReplay();broadcast(room,"IMPOSTOR_REPLAY_READY");
                }else{room.impostor=null;broadcast(room,"IMPOSTOR_LOBBY_RETURNED");}
            }
            reply(peer,room,member,message);return;
        }
        if(message.type().equals("START_GAME")) {
            requireHost(member);
            String introId=Protocol.string(data,"introId");
            if(data.has("introId")&&!introId.equals(com.erni.finalanswer.gameplay.intro.IntroDefinition.RUSSIAN.introId()))throw new Failure(400,"INVALID_INTRO");
            if(room.game!=null || room.cursed!=null || room.impostor!=null&&room.impostor.result()==null) throw new Failure(409,"GAME_ALREADY_STARTED");
            Set<String> participants=new LinkedHashSet<>();
            room.members.values().stream().filter(m->m.peer!=null&&!m.left).forEach(m->participants.add(m.id));
            if(room.members.isEmpty()) throw new Failure(409,"NOT_ENOUGH_PLAYERS");
            if(room.members.values().stream().anyMatch(m->m.peer==null||m.left))throw new Failure(409,"PLAYER_OFFLINE");
            if(room.members.values().stream().map(m->m.characterId).distinct().count()!=participants.size())throw new Failure(409,"CHARACTER_IN_USE");
            if(room.impostor!=null){room.lastImpostorResult=room.impostor.result();room.impostor.close();room.impostor=null;}
            room.quizEarned.clear();room.game=new GameSession(room.questionCount,participants,endPolicy,now(),room.language);
            if(!introId.isEmpty()){
                room.game.intro=new com.finalanswer.server.game.IntroGate(now());
            }
            broadcast(room,"GAME_STARTED");
            reply(peer,room,member,message); return;
        }
        if(message.type().equals("SUBMIT_FINAL_VOTE")) {
            if(!data.keySet().equals(Set.of("roomCode","sessionId","suspectId")) || suppliedCode.isBlank()
                || Protocol.string(data,"sessionId").isBlank() || Protocol.string(data,"suspectId").isBlank())
                throw new Failure(400,"INVALID_FINAL_VOTE");
            if(member.host || member.left)throw new Failure(403,"NOT_ELIGIBLE");
            if(room.impostor==null || !room.impostor.id.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_IMPOSTOR_SESSION");
            room.impostor.submitFinalVote(member.id,Protocol.string(data,"suspectId"),now());
            peer.send(Protocol.event("FINAL_VOTE_ACCEPTED",message.requestId(),snapshot(room,member,false)));
            broadcast(room,"IMPOSTOR_UPDATED");return;
        }
        if(message.type().equals("IMPOSTOR_TYPING")){
            if(!data.keySet().equals(Set.of("roomCode","sessionId","round"))||suppliedCode.isBlank()||!data.get("round").isJsonPrimitive()||!data.get("round").toString().matches("[1-3]"))throw new Failure(400,"INVALID_CLUE");
            if(member.host||member.left)throw new Failure(403,"NOT_ELIGIBLE");
            if(room.impostor==null||!room.impostor.id.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_IMPOSTOR_SESSION");
            if(room.impostor.typing(member.id,data.get("round").getAsInt(),now())&&room.host.peer!=null)
                room.host.peer.send(Protocol.event("IMPOSTOR_WRITING",message.requestId(),snapshot(room,room.host,false)));
            return;
        }
        if(message.type().equals("SUBMIT_CLUE")) {
            if(!data.keySet().equals(Set.of("roomCode","sessionId","round","clue")) || suppliedCode.isBlank()
                || !data.get("round").isJsonPrimitive() || !data.get("round").getAsJsonPrimitive().isNumber()
                || !data.get("round").toString().matches("[1-3]") || !data.get("clue").isJsonPrimitive()
                || !data.get("clue").getAsJsonPrimitive().isString())throw new Failure(400,"INVALID_CLUE");
            if(member.host || member.left)throw new Failure(403,"NOT_ELIGIBLE");
            if(room.impostor==null || !room.impostor.id.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_IMPOSTOR_SESSION");
            room.impostor.submitClue(member.id,data.get("round").getAsInt(),data.get("clue").getAsString(),now());
            peer.send(Protocol.event("CLUE_ACCEPTED",message.requestId(),snapshot(room,member,false)));
            broadcast(room,room.impostor.phase()==com.erni.finalanswer.gameplay.impostor.ImpostorPhase.ROUND_CLUE_REVEAL?
                "IMPOSTOR_CLUES_REVEALED":"IMPOSTOR_UPDATED");
            return;
        }
        if(message.type().equals("SUBMIT_SUSPICION")) {
            if(!data.keySet().equals(Set.of("roomCode","sessionId","round","suspectId")))
                throw new Failure(400,"INVALID_SUSPICION");
            JsonElement round=data.get("round");
            if(round==null || !round.isJsonPrimitive() || !round.getAsJsonPrimitive().isNumber()
                || !round.toString().matches("[1-3]") || Protocol.string(data,"suspectId").isBlank()
                || Protocol.string(data,"roomCode").isBlank()) throw new Failure(400,"INVALID_SUSPICION");
            if(member.host || member.left) throw new Failure(403,"NOT_ELIGIBLE");
            if(room.impostor==null || !room.impostor.id.equals(Protocol.string(data,"sessionId")))
                throw new Failure(409,"STALE_SUSPICION");
            room.impostor.submit(member.id,Protocol.string(data,"suspectId"),round.getAsInt(),now());
            peer.send(Protocol.event("SUSPICION_ACCEPTED",message.requestId(),snapshot(room,member,false)));
            broadcast(room,room.impostor.current().finalized()?"SUSPICION_FINALIZED":"SUSPICION_UPDATED");
            return;
        }
        GameSession game=room.game;
        if(Set.of("INTRO_READY","SKIP_INTRO","INTRO_PAUSE","INTRO_RESUME").contains(message.type())){
            requireHost(member);
            if(game==null||game.intro==null||!game.id.equals(Protocol.string(data,"gameId"))
                ||!com.erni.finalanswer.gameplay.intro.IntroDefinition.RUSSIAN.introId().equals(Protocol.string(data,"introId")))throw new Failure(409,"STALE_INTRO");
            if(game.intro.completed()){reply(peer,room,member,message);return;}
            if(game.phase!=Phase.STARTING)throw new Failure(409,"INVALID_PHASE");
            switch(message.type()){
                case "INTRO_PAUSE" -> game.intro.pause(now());
                case "INTRO_RESUME" -> game.intro.resume(now());
                default -> {
                    if(message.type().equals("INTRO_READY")&&!game.intro.ready(now()))throw new Failure(409,"INTRO_NOT_READY");
                    game.intro.complete();if(startOnlyChallenge(room))broadcast(room,"THINK_OR_DIE_STARTED");else{game.next(now());broadcast(room,"QUESTION_STARTED");}
                }
            }
            if(game.phase==Phase.STARTING)broadcast(room,"INTRO_UPDATED");
            reply(peer,room,member,message);return;
        }
        if(game==null || !game.id.equals(Protocol.string(data,"gameId")) || game.question()==null
            || !game.question().id().equals(Protocol.string(data,"questionId"))) throw new Failure(409,"STALE_QUESTION");
        switch(message.type()) {
            case "PRESENTATION_READY" -> {
                requireHost(member);
                if(game.phase==Phase.QUESTION_PRESENTATION) { game.beginAnswers(now()); broadcast(room,"ANSWERING_STARTED"); }
                else if(game.phase!=Phase.ANSWERING) throw new Failure(409,"INVALID_PHASE");
            }
            case "REVEAL_READY" -> {
                requireHost(member);
                if(game.phase==Phase.REVEALING) {
                    if(now()<game.endedAt+Protocol.CLOCK_EXIT_MILLIS) throw new Failure(409,"NOT_READY");
                    game.reveal(now());
                    for(Member player:room.members.values()) if(game.submitted.getOrDefault(player.id,-1)==game.question().correctAnswerIndex()){ player.score+=100;room.quizEarned.merge(player.id,100,Integer::sum);
                        room.souls.reward(player.id,com.finalanswer.server.economy.SoulsRewards.QUIZ_CORRECT_ANSWER,com.finalanswer.server.economy.SoulsRewards.REASON_QUIZ_CORRECT,"quiz/"+game.id+"/"+game.question().id()); }
                    broadcast(room,"REVEAL_STARTED"); broadcast(room,"QUESTION_RESULTS"); broadcast(room,"RESULTS_STARTED");
                } else if(game.phase!=Phase.RESULTS) throw new Failure(409,"INVALID_PHASE");
            }
            case "NEXT_READY" -> {
                requireHost(member);
                if(room.challenge!=null){reply(peer,room,member,message);return;} // the challenge advances the match itself
                if(!game.resultHoldComplete(now())) throw new Failure(409,"NOT_READY");
                if(room.cursed!=null)throw new Failure(409,"CURSED_IN_PROGRESS");
                var roster=room.members.values().stream().filter(m->!m.host&&!m.left&&game.participants.contains(m.id)).toList();
                var hiders=roster.stream().filter(m->m.alive&&game.submitted.getOrDefault(m.id,-1)!=game.question().correctAnswerIndex()).map(m->m.id).collect(java.util.stream.Collectors.toSet());
                if(!hiders.isEmpty()&&hiders.size()<roster.size()){
                    room.cursed=new CursedBoxesSession(roster.stream().map(m->new CursedBoxesSession.Player(m.id,m.name,m.characterId)).toList(),hiders,1,true);
                    broadcast(room,"CURSED_BOXES_STARTED");
                }else if(startChallenge(room))broadcast(room,"THINK_OR_DIE_STARTED");
                else{game.next(now());broadcast(room,game.phase==Phase.GAME_FINISHED?"GAME_FINISHED":"QUESTION_STARTED");}
            }
            case "SUBMIT_ANSWER" -> {
                if(member.host||member.left||!game.participants.contains(member.id)) throw new Failure(403,"NOT_A_PLAYER");
                if(game.phase!=Phase.ANSWERING || now()>=game.deadline) throw new Failure(409,
                    game.phase==Phase.QUESTION_PRESENTATION?"ANSWERING_NOT_STARTED":"ANSWER_TOO_LATE");
                if(game.submitted.containsKey(member.id)) throw new Failure(409,"ANSWER_ALREADY_SUBMITTED");
                JsonElement value=data.get("answerIndex");
                if(value==null || !value.isJsonPrimitive() || !value.getAsJsonPrimitive().isNumber()
                    || !value.toString().matches("[0-3]")) throw new Failure(400,"INVALID_ANSWER");
                game.submitted.put(member.id,value.getAsInt());
                peer.send(Protocol.event("ANSWER_ACCEPTED",message.requestId(),snapshot(room,member,false)));
                broadcast(room,"ROOM_UPDATED");
                if(game.endPolicy==EndPolicy.ALL_SUBMITTED_OR_TIMEOUT && game.allSubmitted()) {
                    game.endAnswers(now()); broadcast(room,"ANSWERING_FINISHED");
                }
                return;
            }
            default -> throw new Failure(400,"UNKNOWN_EVENT");
        }
        reply(peer,room,member,message);
    }
    private int cursedNumber(JsonObject data,String key,int min,int max){
        var value=data.get(key);
        if(value==null||!value.isJsonPrimitive()||!value.getAsJsonPrimitive().isNumber()||!value.toString().matches("[0-9]{1,2}"))throw new Failure(400,"INVALID_CURSED_ACTION");
        int number=value.getAsInt();if(number<min||number>max)throw new Failure(400,key.equals("boxId")?"INVALID_BOX":"INVALID_CURSED_ACTION");return number;
    }
    /** THE CURSED CARDS: host starts/ends; seated players draw; spectators curse. All checks are server-side. */
    private void cardsCommand(Room room,Member member,Peer peer,Message message){
        JsonObject data=message.payload();
        switch(message.type()){
            case "START_CARDS"->{
                requireHost(member);
                if(room.game!=null||room.impostor!=null||room.cursed!=null||room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null)throw new Failure(409,"GAME_ALREADY_STARTED");
                if(!room.lobbyId.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_CARDS_SESSION");
                List<String> online=room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).toList();
                List<String> seats;
                if(data.has("participantIds")){seats=new ArrayList<>();for(JsonElement e:data.getAsJsonArray("participantIds"))seats.add(e.getAsString());
                    if(!online.containsAll(seats))throw new Failure(400,"INVALID_CARDS_ROSTER");}
                else seats=List.copyOf(online); // everyone plays; never drop players to fit 4–6 (the session refuses instead)
                List<String> watching=online.stream().filter(id->!seats.contains(id)).toList();
                room.cards=new CursedCardsSession(seats,watching,random,now());
                System.out.println("[cursed-cards] start room="+room.code+" seats="+seats.size()+" spectators="+watching.size());
                broadcast(room,"CARDS_STARTED");
            }
            case "END_CARDS"->{requireHost(member);requireCards(room,data);room.cards=null;room.lobbyId=UUID.randomUUID().toString();broadcast(room,"CARDS_ENDED");}
            case "CARDS_DRAW"->{requireCards(room,data);
                int turn,slot;Integer rev=null;try{turn=data.get("turn").getAsInt();slot=data.get("slot").getAsInt();if(data.has("revision"))rev=data.get("revision").getAsInt();}catch(RuntimeException e){throw new Failure(400,"INVALID_CARDS_ACTION");}
                if(room.cards.draw(member.id,message.requestId(),turn,slot,rev,now()))broadcast(room,"CARDS_UPDATED");else reply(peer,room,member,message);}
            case "CARDS_SHUFFLE"->{requireCards(room,data);
                if(room.cards.shuffle(member.id,message.requestId(),now()))broadcast(room,"CARDS_UPDATED");else reply(peer,room,member,message);}
            case "CARDS_VOTE"->{requireCards(room,data);
                if(room.cards.vote(member.id,message.requestId(),Protocol.string(data,"targetId"),now()))broadcast(room,"CARDS_UPDATED");else reply(peer,room,member,message);}
            default->throw new Failure(400,"UNKNOWN_COMMAND");
        }
    }
    /** THE FORGOTTEN ROOM: host starts/ends; seated players submit once. Score-only: points are added to each player's score once. */
    private void forgottenCommand(Room room,Member member,Peer peer,Message message){
        JsonObject data=message.payload();
        switch(message.type()){
            case "START_FORGOTTEN_ROOM"->{
                requireHost(member);
                if(room.game!=null||room.impostor!=null||room.cursed!=null||room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null)throw new Failure(409,"GAME_ALREADY_STARTED");
                if(!room.lobbyId.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_ROOM_SESSION");
                var difficulty=com.erni.finalanswer.gameplay.forgottenroom.RoomDifficulty.parse(data.has("difficulty")?data.get("difficulty").getAsString():null);
                List<String> seats=room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).toList();
                room.forgotten=new ForgottenRoomSession(seats,difficulty,random.nextLong(),now());
                System.out.println("[forgotten-room] start room="+room.code+" seats="+seats.size()+" difficulty="+difficulty);
                broadcast(room,"FORGOTTEN_ROOM_STARTED");
            }
            case "END_FORGOTTEN_ROOM"->{requireHost(member);requireForgotten(room,data);room.forgotten=null;room.lobbyId=UUID.randomUUID().toString();broadcast(room,"FORGOTTEN_ROOM_ENDED");}
            case "ROOM_SUBMIT"->{requireForgotten(room,data);
                List<com.erni.finalanswer.gameplay.forgottenroom.RoomScoring.Guess> guesses=new ArrayList<>();
                try{for(JsonElement e:data.getAsJsonArray("answers")){var o=e.getAsJsonObject();
                    guesses.add(new com.erni.finalanswer.gameplay.forgottenroom.RoomScoring.Guess(o.get("slot").getAsString()));}}
                catch(RuntimeException e){throw new Failure(400,"ROOM_INVALID_ANSWERS");}
                if(room.forgotten.submit(member.id,message.requestId(),guesses,now())){
                    room.forgotten.everyoneAnswered(room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).toList(),now());
                    broadcast(room,"FORGOTTEN_ROOM_UPDATED");}
                else reply(peer,room,member,message);}
            default->throw new Failure(400,"UNKNOWN_COMMAND");
        }
    }
    static final long BREACH_AUTO_END_MS=20_000;
    private void endBreach(Room room){room.breach.close();room.breach=null;room.breachFinishedAt=0;room.breachKeysBought.clear();room.members.values().removeIf(m->m.left);room.lobbyId=UUID.randomUUID().toString();broadcast(room,"SYSTEM_BREACH_FINISHED");}
    private boolean miniGameRunning(Room room){return (room.raceSession!=null&&!room.raceSession.ended)||room.breach!=null||room.cursed!=null||room.impostor!=null||room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.challenge!=null;}
    /** A ghost who bought their way back returns at the next safe moment: in the lobby, or before the next question's answers open. */
    private void applyRevivals(Room room){
        if(miniGameRunning(room))return;boolean changed=false;
        for(Member m:room.members.values()){if(!m.revivalPending||m.left)continue;
            if(m.alive){m.revivalPending=false;continue;}
            if(room.game==null||room.game.phase==Phase.GAME_FINISHED){m.alive=true;m.revivalPending=false;changed=true;}
            else if(room.game.phase==Phase.QUESTION_PRESENTATION){room.game.participants.add(m.id);m.alive=true;m.revivalPending=false;changed=true;}}
        if(changed)broadcast(room,"PLAYER_REVIVED");
    }
    private Set<String> breachOnline(Room room){return room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).collect(java.util.stream.Collectors.toSet());}
    private Map<String,String> breachNames(Room room){Map<String,String> names=new LinkedHashMap<>();for(Member m:room.members.values())names.put(m.id,m.name);return names;}
    private boolean tickBreach(Room room){
        var before=room.breach.phase();boolean changed=room.breach.tick(now(),breachOnline(room));var result=room.breach.outcome(breachNames(room));
        if(result!=null&&!room.breachScored){room.breachScored=true;room.lastBreachResult=result;for(var row:result.rankings())for(Member m:room.members.values())if(m.id.equals(row.playerId()))m.score=(int)Math.min(Integer.MAX_VALUE,(long)m.score+row.accessPoints());
            // the last place among the living is executed on the host screen and becomes a ghost
            if(result.rankings().size()>=2){String last=result.rankings().getLast().playerId();for(Member m:room.members.values())if(m.id.equals(last))m.alive=false;}broadcast(room,"SYSTEM_BREACH_RESULTS");changed=true;}
        if(before!=room.breach.phase()&&room.breach.phase()!=SystemBreachPhase.RESULTS)broadcast(room,room.breach.phase()==SystemBreachPhase.FINISHED?"SYSTEM_BREACH_FINISHED":"SYSTEM_BREACH_STATE");
        for(var event:room.breach.eventsAfter(room.breachEventSequence)){
            room.breachEventSequence=event.sequence();
            String type=switch(event.type()){case "RECOVERY_START","RECOVERY_RETRY"->"SYSTEM_BREACH_RECOVERY_START";case "RECOVERY_SUCCEEDED","EMERGENCY_RESTORED"->"SYSTEM_BREACH_RECOVERY_RESULT";case "ATTACK_EXPIRED","ATTACK_INTERRUPTED"->"SYSTEM_BREACH_ATTACK_RESULT";default->"";};
            if(!type.isEmpty())broadcast(room,type);
        }
        return changed;
    }
    public synchronized SystemBreachView.Outcome completedSystemBreachResult(String code){return find(code).lastBreachResult;}
    private void systemBreachCommand(Room room,Member member,Peer peer,Message message){
        JsonObject data=message.payload();String action=message.type().substring("SYSTEM_BREACH_".length());
        if(action.equals("START")){
            requireHost(member);
            if(room.breach!=null&&room.breachStartRequest.equals(message.requestId())){reply(peer,room,member,message);return;}
            if(room.game!=null||room.impostor!=null||room.cursed!=null||room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null||!room.webGameId.isEmpty())throw new Failure(409,"GAME_ALREADY_STARTED");
            if(!data.keySet().stream().allMatch(Set.of("roomCode","sessionId","difficulty")::contains)||!room.lobbyId.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"SB_STALE_SESSION");
            int difficulty=1;try{if(data.has("difficulty")){var e=data.get("difficulty");if(!e.isJsonPrimitive()||!e.getAsJsonPrimitive().isNumber()||!e.toString().matches("[1-3]"))throw new IllegalArgumentException();difficulty=e.getAsInt();}}
            catch(RuntimeException error){throw new Failure(400,"SB_INVALID_DIFFICULTY");}
            var seats=room.members.values().stream().filter(m->m.peer!=null&&!m.left&&m.alive).map(m->m.id).toList();
            try{room.breach=new SystemBreachSession(seats,now(),breachConfig,random,difficulty);room.breach.language(room.language);room.breach.partyMode();}catch(BreachFailure error){throw new Failure(409,error.getMessage());}
            room.breachScored=false;room.breachEventSequence=0;room.breachStartRequest=message.requestId();room.lastBreachResult=null;broadcast(room,"SYSTEM_BREACH_START");return;
        }
        if(room.breach==null||!room.breach.id.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"SB_STALE_SESSION");
        if(action.equals("END")){
            if(!Set.of("roomCode","sessionId").containsAll(data.keySet()))throw new Failure(400,"SB_INVALID_ACTION");
            requireHost(member);if(room.breach.phase()!=SystemBreachPhase.FINISHED)throw new Failure(409,"SB_NOT_FINISHED");
            endBreach(room);return;
        }
        if(action.equals("STATE")){if(!Set.of("roomCode","sessionId").containsAll(data.keySet()))throw new Failure(400,"SB_INVALID_ACTION");reply(peer,room,member,message);return;}
        if(member.host)throw new Failure(403,"SB_NOT_A_PLAYER");
        if(action.equals("BUY_KEY")){
            if(!Set.of("roomCode","sessionId").containsAll(data.keySet()))throw new Failure(400,"SB_INVALID_ACTION");
            int bought=room.breachKeysBought.getOrDefault(member.id,0);
            if(bought>=com.finalanswer.server.economy.SoulsPrices.SB_KEY_LIMIT)throw new Failure(409,"SB_KEY_LIMIT");
            if(!room.breach.canReceiveKey(member.id,now()))throw new Failure(409,"SB_NOT_ACTIVE");
            if(!room.souls.spend(member.id,com.finalanswer.server.economy.SoulsPrices.SB_KEY,"SB_KEY","sbkey/"+room.breach.id+"/"+message.requestId()))throw new Failure(409,"SB_NOT_ENOUGH_SOULS");
            room.breachKeysBought.put(member.id,bought+1);room.breach.grantKey(member.id,now());
            peer.send(Protocol.event("SYSTEM_BREACH_PLAYER_UPDATE",message.requestId(),snapshot(room,member,false)));broadcast(room,"SYSTEM_BREACH_PLAYER_UPDATE");return;
        }
        try{
            var result=room.breach.act(member.id,message.requestId(),action,data,now(),breachOnline(room));tickBreach(room);
            Map<String,Object> reply=new LinkedHashMap<>(snapshot(room,member,false));reply.put("systemBreachAction",result);
            peer.send(Protocol.event("SYSTEM_BREACH_"+result.event(),message.requestId(),reply));broadcast(room,"SYSTEM_BREACH_PLAYER_UPDATE");
        }catch(BreachFailure error){throw new Failure(409,error.getMessage());}
    }

    /** THE FINAL SECOND: host starts/ends; seated players stop once. The worst result(s) become ghosts at the reveal. */
    private void finalSecondCommand(Room room,Member member,Peer peer,Message message){
        JsonObject data=message.payload();
        switch(message.type()){
            case "START_FINAL_SECOND"->{
                requireHost(member);
                if(room.game!=null||room.impostor!=null||room.cursed!=null||room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null)throw new Failure(409,"GAME_ALREADY_STARTED");
                if(!room.lobbyId.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_FS_SESSION");
                List<String> seats=room.members.values().stream().filter(m->m.peer!=null&&!m.left&&m.alive).map(m->m.id).toList();
                FinalSecondSession.Task task;
                try{task=data.has("task")?FinalSecondSession.Task.valueOf(data.get("task").getAsString().toUpperCase(Locale.ROOT)):room.fsTasks.drawTask(random);}
                catch(RuntimeException error){throw new Failure(400,"FS_INVALID_TASK");}
                room.finalSecond=new FinalSecondSession(seats,now(),task,random);
                System.out.println("[final-second] start room="+room.code+" seats="+seats.size()+" task="+room.finalSecond.task);
                broadcast(room,"FINAL_SECOND_STARTED");
            }
            case "END_FINAL_SECOND"->{requireHost(member);requireFinalSecond(room,data);room.finalSecond=null;room.lobbyId=UUID.randomUUID().toString();broadcast(room,"FINAL_SECOND_ENDED");}
            case "FS_START"->{requireFinalSecond(room,data);
                Long at=null;Integer turn=null;
                try{if(data.has("clientAt"))at=data.get("clientAt").getAsLong();if(data.has("turnId"))turn=data.get("turnId").getAsInt();}catch(RuntimeException error){throw new Failure(400,"FS_INVALID_PRESS");}
                if(room.finalSecond.start(member.id,message.requestId(),at,turn,now()))broadcast(room,"FINAL_SECOND_UPDATED");else reply(peer,room,member,message);
            }
            case "FS_STOP"->{requireFinalSecond(room,data);
                Long client=null;try{if(data.has("elapsedMs")&&!data.get("elapsedMs").isJsonNull())client=data.get("elapsedMs").getAsLong();}catch(RuntimeException e){throw new Failure(400,"FS_INVALID_STOP");}
                Long at=null;Integer turn=null;
                try{if(data.has("clientAt"))at=data.get("clientAt").getAsLong();if(data.has("turnId"))turn=data.get("turnId").getAsInt();}catch(RuntimeException error){throw new Failure(400,"FS_INVALID_PRESS");}
                if(room.finalSecond.stop(member.id,message.requestId(),client,at,turn,now())){
                    room.finalSecond.everyoneStopped(room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).toList(),now());
                    tickFinalSecond(room);broadcast(room,"FINAL_SECOND_UPDATED");}
                else reply(peer,room,member,message);}
            default->throw new Failure(400,"UNKNOWN_COMMAND");
        }
    }

    // ---------------------------------------------------------------- RARE MINDS — DEADLY ANSWERS
    /** Local frequency statistics for rarity (tests replace it with an in-memory store). */
    public com.finalanswer.server.game.rareminds.RarityStats rareStats;
    private com.finalanswer.server.game.rareminds.RarityStats rareStats(){if(rareStats==null)rareStats=com.finalanswer.server.game.rareminds.RarityStats.FileStore.configured();return rareStats;}
    static final long RARE_MINDS_AUTO_END_MS=25_000;
    /** Host starts/ends; seated players send throttled drafts and one locked answer per question. */
    private void rareMindsCommand(Room room,Member member,Peer peer,Message message){
        JsonObject data=message.payload();
        try{switch(message.type()){
            case "START_RARE_MINDS"->{
                requireHost(member);
                if(room.game!=null||room.impostor!=null||room.cursed!=null||room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null||!room.webGameId.isEmpty())throw new Failure(409,"GAME_ALREADY_STARTED");
                if(!room.lobbyId.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_RM_SESSION");
                List<String> seats=room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).toList();
                com.finalanswer.server.game.rareminds.RareMindsSession.Format forced=null;
                if(Boolean.getBoolean("race.qa")&&data.has("format"))try{forced=com.finalanswer.server.game.rareminds.RareMindsSession.Format.valueOf(Protocol.string(data,"format"));}catch(RuntimeException e){throw new Failure(400,"RM_INVALID_FORMAT");}
                Boolean forcedRace=Boolean.getBoolean("race.qa")&&data.has("race")?data.get("race").getAsBoolean():null;
                room.rareMinds=new com.finalanswer.server.game.rareminds.RareMindsSession(seats,com.finalanswer.server.game.rareminds.RareQuestionBank.load(),rareStats(),random,now(),forced,forcedRace);room.rareMindsDoneAt=0;
                System.out.println("[rare-minds] start room="+room.code+" seats="+seats.size()+" format="+room.rareMinds.format+" race="+room.rareMinds.race);
                broadcast(room,"RARE_MINDS_STARTED");
            }
            case "END_RARE_MINDS"->{requireHost(member);requireRareMinds(room,data);endRareMinds(room);}
            case "RM_DRAFT"->{requireRareMinds(room,data);if(member.host)throw new Failure(403,"RM_NOT_A_PLAYER");
                room.rareMinds.draft(member.id,intField(data,"question"),Protocol.string(data,"text"),data.has("risk")&&data.get("risk").getAsBoolean(),now());pushRareLive(room);}
            case "RM_SUBMIT"->{requireRareMinds(room,data);if(member.host)throw new Failure(403,"RM_NOT_A_PLAYER");
                var rm=room.rareMinds;
                if(rm.submit(member.id,message.requestId(),intField(data,"question"),Protocol.string(data,"text"),data.has("risk")&&data.get("risk").getAsBoolean(),now())){
                    rm.everyoneAnswered(room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).toList(),now());
                    broadcast(room,"RARE_MINDS_UPDATED");
                }else reply(peer,room,member,message); // a retried request: the answer was already locked once
            }
            default->throw new Failure(400,"UNKNOWN_COMMAND");
        }}catch(com.finalanswer.server.game.rareminds.RareMindsSession.Failure f){throw new Failure(f.status,f.getMessage());}
        catch(UnsupportedOperationException|ClassCastException|IllegalStateException e){throw new Failure(400,"RM_INVALID_MESSAGE");}
    }
    private static int intField(JsonObject data,String key){try{return data.get(key).getAsInt();}catch(RuntimeException e){throw new Failure(400,"RM_INVALID_MESSAGE");}}
    private static void requireRareMinds(Room room,JsonObject data){if(room.rareMinds==null&&room.thinkOrDie==null||!room.rareMinds.id.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_RM_SESSION");}
    private void endRareMinds(Room room){room.rareMinds=null;room.rareMindsDoneAt=0;room.lobbyId=UUID.randomUUID().toString();broadcast(room,"RARE_MINDS_ENDED");}
    /** Live typing goes to the host's own client only, at most ~8 times a second (the rest follows on the next tick). */
    private void pushRareLive(Room room){
        var rm=room.rareMinds;if(rm==null||!rm.liveDirty||now()-room.rareLiveAt<120||room.host.peer==null)return;
        rm.liveDirty=false;room.rareLiveAt=now();room.host.peer.send(Protocol.event("RARE_MINDS_LIVE","",snapshot(room,room.host,false)));
    }
    private void tickRareMinds(Room room){
        var rm=room.rareMinds;pushRareLive(room);boolean changed=rm.tick(now());
        if(!changed&&rm.phase()==com.finalanswer.server.game.rareminds.RareMindsSession.Phase.QUESTION_ACTIVE)changed=rm.everyoneAnswered(room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).toList(),now());
        if(changed){scoreFinishedModes(room);broadcast(room,"RARE_MINDS_UPDATED");}
        // nobody is stuck on a finished match: if the host never closes it, the room returns to the lobby
        if(rm.phase()==com.finalanswer.server.game.rareminds.RareMindsSession.Phase.COMPLETED){if(room.rareMindsDoneAt==0)room.rareMindsDoneAt=now();else if(now()-room.rareMindsDoneAt>=RARE_MINDS_AUTO_END_MS)endRareMinds(room);}
    }
    /**
     * The match souls go into the room's SOULS wallet once (one reward key per match and player, so reconnects,
     * repeated ticks or retried messages never pay twice); the usual place points go to the round score.
     */
    private void payRareMinds(Room room,com.finalanswer.server.game.rareminds.RareMindsSession rm){
        if(rm.paid)return;rm.paid=true;Map<String,Integer> pts=new HashMap<>();
        for(var s:rm.standings()){
            if(s.souls()>0)room.souls.reward(s.playerId(),s.souls(),"RARE_MINDS","rare-minds/"+rm.id);
            pts.put(s.playerId(),s.alive()?ModeScoring.place(s.rank()):ModeScoring.OUT);
        }
        award(room,pts);publishSummary(room,pts,"rare-minds");broadcast(room,"SOULS_UPDATED");
    }
    /**
     * HOST-ONLY private monitor (what everyone is typing). Authenticated by the host token, served over HTTP so it
     * never shares the host's game socket, and never broadcast to phones or the public screen.
     */
    public synchronized String rareMindsMonitor(String code,String token){
        Room room=find(code);Member m=authenticate(room,token==null?"":token);requireHost(m);tickRoom(room);
        if(room.rareMinds==null){Map<String,Object> v=new LinkedHashMap<>();v.put("active",false);v.put("serverTime",now());return json(v);}
        Map<String,Object> v=room.rareMinds.monitor(now());v.put("active",true);
        List<Map<String,Object>> names=new ArrayList<>();for(Member p:room.members.values())names.add(Map.of("id",p.id,"name",p.name,"characterId",p.characterId,"online",p.peer!=null&&!p.left));v.put("roster",names);
        return json(v);
    }
    // ---------------------------------------------------------------- THINK OR DIE
    private com.finalanswer.server.validation.ValidationEngine validationEngine;
    /** One engine per server: deterministic steps, the local AI cache, and the optional AI pack when configured. */
    private synchronized com.finalanswer.server.validation.ValidationEngine validationEngine(){
        if(validationEngine==null){var ai=com.finalanswer.server.validation.LlamaCppJudge.configured();
            validationEngine=new com.finalanswer.server.validation.ValidationEngine(new com.finalanswer.server.validation.WordDictionary(),ai==null?com.finalanswer.server.validation.ValidationCache.NONE:com.finalanswer.server.validation.ValidationCache.FileStore.configured(),ai,ai==null?com.finalanswer.server.validation.LearnedAnswers.NONE:com.finalanswer.server.validation.LearnedAnswers.configured());
            System.out.println("[think-or-die] validation engine ready, AI judge "+(ai==null?"off":ai.modelVersion()));}
        return validationEngine;
    }
    static final long THINK_OR_DIE_AUTO_END_MS=25_000;
    /** Host starts/ends; every seated player (alive or ghost) submits answers and votes on disputed ones. */
    private void thinkOrDieCommand(Room room,Member member,Peer peer,Message message){
        JsonObject data=message.payload();
        try{switch(message.type()){
            case "START_THINK_OR_DIE"->{
                requireHost(member);
                if(room.game!=null||room.impostor!=null||room.cursed!=null||room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null||!room.webGameId.isEmpty())throw new Failure(409,"GAME_ALREADY_STARTED");
                if(!room.lobbyId.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_TOD_SESSION");
                List<Member> seated=room.members.values().stream().filter(m->m.peer!=null&&!m.left).toList();
                Set<String> ghosts=new HashSet<>();for(Member m:seated)if(!m.alive)ghosts.add(m.id);
                var cfg=com.finalanswer.server.game.thinkordie.ThinkOrDieConfig.DEFAULT;
                // the standalone mode is survival: turns, a shrinking clock, lives (every seated player starts alive)
                var pack=com.finalanswer.server.validation.CategoryPack.load();int want=Math.min(12,pack.size(room.language));
                var cats=pack.draw(want,room.language,random);
                String forced=Boolean.getBoolean("race.qa")?System.getProperty("thinkordie.integrated.category",""):"";
                if(!forced.isEmpty()&&pack.get(forced)!=null){var l=new ArrayList<>(cats);l.add(0,pack.get(forced));cats=l;}
                String lang=Boolean.getBoolean("race.qa")&&!System.getProperty("thinkordie.integrated.lang","").isEmpty()?System.getProperty("thinkordie.integrated.lang"):room.language;
                room.thinkOrDie=new com.finalanswer.server.game.thinkordie.ThinkOrDieSession(seated.stream().map(m->m.id).toList(),cats,validationEngine(),cfg,todSurvival(data),lang,now(),todFormat(data,seated.size()),random);room.thinkOrDieDoneAt=0;
                System.out.println("[think-or-die] start room="+room.code+" seats="+seated.size()+" ghosts="+ghosts.size());
                broadcast(room,"THINK_OR_DIE_STARTED");
            }
            case "END_THINK_OR_DIE"->{requireHost(member);requireThinkOrDie(room,data);if(room.thinkOrDie==null)throw new Failure(409,"STALE_TOD_SESSION");endThinkOrDie(room);}
            case "TOD_SUBMIT"->{requireThinkOrDie(room,data);if(member.host)throw new Failure(403,"TOD_NOT_A_PLAYER");
                String id=tod(room).submit(member.id,message.requestId(),intField(data,"round"),Protocol.string(data,"text"),now());
                if(id!=null&&tod(room).survival!=null)broadcast(room,"THINK_OR_DIE_UPDATED"); // survival: the whole room sees the turn
                else if(id!=null)pushThinkOrDie(room,member);else reply(peer,room,member,message);}
            case "TOD_PREVIEW"->{requireThinkOrDie(room,data);if(member.host)return; // first Enter: the full name of a known answer, nothing counted
                String text=Protocol.string(data,"text");
                peer.send(Protocol.event("THINK_OR_DIE_PREVIEW",message.requestId(),Map.of("text",text==null?"":text,"label",tod(room).preview(text))));}
            case "TOD_TYPING"->{requireThinkOrDie(room,data);if(member.host)return; // live letters of the answering player, throttled to ~8 a second
                if(tod(room).typing(member.id,Protocol.string(data,"text"))&&now()-room.thinkOrDieLiveAt>=120){room.thinkOrDieLiveAt=now();tod(room).liveDirty=false;broadcast(room,"THINK_OR_DIE_UPDATED");}}
            case "TOD_VOTE"->{requireThinkOrDie(room,data);if(member.host)throw new Failure(403,"TOD_NOT_A_PLAYER");
                tod(room).vote(member.id,Protocol.string(data,"disputeId"),data.has("accept")&&data.get("accept").getAsBoolean(),now());
                broadcast(room,"THINK_OR_DIE_UPDATED");}
            default->throw new Failure(400,"UNKNOWN_COMMAND");
        }}catch(com.finalanswer.server.game.thinkordie.ThinkOrDieSession.Failure f){throw new Failure(f.status,f.getMessage());}
        catch(UnsupportedOperationException|ClassCastException|IllegalStateException e){throw new Failure(400,"TOD_INVALID_MESSAGE");}
    }
    /** Optional host settings on START_THINK_OR_DIE: "lives" (1-5), "turnSeconds" (5-20), "speedUp" (turns get shorter each lap). */
    private static com.finalanswer.server.game.thinkordie.SurvivalConfig todSurvival(JsonObject data){
        var d=com.finalanswer.server.game.thinkordie.SurvivalConfig.DEFAULT;
        if(!data.has("lives")&&!data.has("turnSeconds")&&!data.has("speedUp"))return d;
        try{int lv=data.has("lives")?data.get("lives").getAsInt():d.lives();int ts=data.has("turnSeconds")?data.get("turnSeconds").getAsInt():(int)(d.turnStartMs()/1000);
            boolean sp=!data.has("speedUp")||data.get("speedUp").getAsBoolean();return d.with(lv,ts,sp);}
        catch(RuntimeException e){throw new Failure(400,"TOD_INVALID_SETTINGS");}
    }
    /** START_THINK_OR_DIE may carry "format": FFA (default), DUEL (1 on 1 knockout) or TEAMS (2 on 2, needs 4 players). */
    private static com.finalanswer.server.game.thinkordie.ThinkOrDieSession.Format todFormat(JsonObject data,int players){
        String f=data.has("format")&&!data.get("format").isJsonNull()?data.get("format").getAsString():"FFA";
        if(Boolean.getBoolean("race.qa")&&!System.getProperty("thinkordie.survival.format","").isEmpty())f=System.getProperty("thinkordie.survival.format");
        try{var v=com.finalanswer.server.game.thinkordie.ThinkOrDieSession.Format.valueOf(f.trim().toUpperCase(java.util.Locale.ROOT));
            if(v==com.finalanswer.server.game.thinkordie.ThinkOrDieSession.Format.TEAMS&&players<4)throw new Failure(409,"TOD_TEAMS_NEED_FOUR");return v;}
        catch(IllegalArgumentException e){throw new Failure(400,"TOD_INVALID_FORMAT");}
    }
    private static void requireThinkOrDie(Room room,JsonObject data){var t=tod(room);if(t==null||!t.id.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_TOD_SESSION");}
    /** The running THINK OR DIE: the standalone show, or the challenge inside the main match (never both). */
    private static com.finalanswer.server.game.thinkordie.ThinkOrDieSession tod(Room room){return room.thinkOrDie!=null?room.thinkOrDie:room.challenge;}
    private void endThinkOrDie(Room room){room.thinkOrDie=null;room.thinkOrDieDoneAt=0;room.lobbyId=UUID.randomUUID().toString();broadcast(room,"THINK_OR_DIE_ENDED");}
    /**
     * A new answer: the author gets their own history at once; everyone else (and the host screen) only a counter
     * update, throttled to ~6 a second so eight fast typists never flood the phones.
     */
    private void pushThinkOrDie(Room room,Member author){
        if(author.peer!=null)author.peer.send(Protocol.event("THINK_OR_DIE_UPDATED","",snapshot(room,author,false)));
        if(now()-room.thinkOrDieLiveAt>=160){room.thinkOrDieLiveAt=now();tod(room).liveDirty=false;if(room.host.peer!=null)room.host.peer.send(Protocol.event("THINK_OR_DIE_UPDATED","",snapshot(room,room.host,false)));}
    }
    private void tickThinkOrDie(Room room){
        var t=room.thinkOrDie;t.connected(room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).toList());
        boolean changed=t.tick(now());pushTouched(room,t);
        for(String id:t.takeRevivals())for(Member m:room.members.values())if(m.id.equals(id)&&!m.alive){m.alive=true;m.revivalPending=false;changed=true;System.out.println("[think-or-die] "+m.name+" resurrected");}
        if(changed){scoreFinishedModes(room);broadcast(room,"THINK_OR_DIE_UPDATED");}
        else if(t.liveDirty&&now()-room.thinkOrDieLiveAt>=160&&room.host.peer!=null){t.liveDirty=false;room.thinkOrDieLiveAt=now();room.host.peer.send(Protocol.event("THINK_OR_DIE_UPDATED","",snapshot(room,room.host,false)));}
        if(t.phase()==com.finalanswer.server.game.thinkordie.ThinkOrDieSession.Phase.COMPLETED){if(room.thinkOrDieDoneAt==0)room.thinkOrDieDoneAt=now();else if(now()-room.thinkOrDieDoneAt>=THINK_OR_DIE_AUTO_END_MS)endThinkOrDie(room);}
    }
    /** Souls once per match and player (reward key), place points to the round score like every other mode. */
    private void payThinkOrDie(Room room,com.finalanswer.server.game.thinkordie.ThinkOrDieSession t){
        if(t.paid)return;t.paid=true;Map<String,Integer> pts=new HashMap<>();
        for(var s:t.standings()){if(s.souls()>0)room.souls.reward(s.playerId(),s.souls(),"THINK_OR_DIE","think-or-die/"+t.id);pts.put(s.playerId(),ModeScoring.place(s.rank()));}
        award(room,pts);publishSummary(room,pts,"think-or-die");broadcast(room,"SOULS_UPDATED");
    }
    /**
     * THINK OR DIE inside the main match: after every Nth classic question (never after the last one) the room runs one
     * integrated round with every seated player, alive or ghost. The match itself waits in RESULTS until it completes.
     * @return true when a challenge started (the caller broadcasts)
     */
    /** QA server only: -Dthinkordie.integrated.only=N plays a match of N THINK OR DIE challenges and no classic questions. */
    private static int onlyChallenges(){if(!Boolean.getBoolean("race.qa"))return 0;try{return Math.max(0,Integer.parseInt(System.getProperty("thinkordie.integrated.only","0").trim()));}catch(NumberFormatException e){return 0;}}
    private boolean startOnlyChallenge(Room room){
        GameSession g=room.game;if(g==null||g.challenges>=onlyChallenges())return false;
        // the host leaves the intro only on a question: open question 1 and hold it in RESULTS behind the challenge
        if(g.phase==Phase.STARTING){g.next(now());g.phase=Phase.RESULTS;g.phaseStartedAt=now();broadcast(room,"QUESTION_STARTED");}
        return startChallenge(room,true);}
    private boolean startChallenge(Room room){return startChallenge(room,false);}
    private boolean startChallenge(Room room,boolean force){
        GameSession g=room.game;if(g==null||room.challenge!=null||room.thinkOrDie!=null)return false;
        int every=com.finalanswer.server.game.thinkordie.ThinkOrDieConfig.matchEvery(),done=g.index+1;
        if(!force&&(every<=0||g.index<0||done%every!=0||done>=g.questions.size()||g.lastChallengeIndex==g.index))return false;
        List<Member> seats=room.members.values().stream().filter(m->!m.host&&!m.left).toList();
        if(seats.size()<com.finalanswer.server.game.thinkordie.ThinkOrDieSession.MIN_PLAYERS||seats.size()>com.finalanswer.server.game.thinkordie.ThinkOrDieSession.MAX_PLAYERS)return false;
        var cfg=com.finalanswer.server.game.thinkordie.ThinkOrDieConfig.INTEGRATED;
        var pack=com.finalanswer.server.validation.CategoryPack.load();com.finalanswer.server.validation.Category cat=null;
        String forced=System.getProperty("thinkordie.integrated.category","");if(!forced.isEmpty())cat=pack.get(forced); // QA and tests
        for(int k=0;k<24&&(cat==null||g.challengeCategories.contains(cat.id())&&forced.isEmpty());k++)cat=pack.draw(1,room.language,random).get(0);
        // QA server only: -Dthinkordie.integrated.qaGhost=<nickname> turns that player into a ghost before the challenge
        if(Boolean.getBoolean("race.qa")){String qg=System.getProperty("thinkordie.integrated.qaGhost","");for(Member m:seats)if(!qg.isEmpty()&&m.name.equals(qg))m.alive=false;}
        Set<String> ghosts=new HashSet<>();for(Member m:seats)if(!m.alive)ghosts.add(m.id);
        g.lastChallengeIndex=g.index;g.challengeCategories.add(cat.id());
        room.challenge=new com.finalanswer.server.game.thinkordie.ThinkOrDieSession(seats.stream().map(m->m.id).toList(),ghosts,List.of(cat),validationEngine(),cfg,Boolean.getBoolean("race.qa")&&!System.getProperty("thinkordie.integrated.lang","").isEmpty()?System.getProperty("thinkordie.integrated.lang"):room.language,now(),g.challenges==0);
        g.challenges++;
        System.out.println("[think-or-die] match challenge room="+room.code+" after question "+done+" seats="+seats.size()+" ghosts="+ghosts.size()+" category="+cat.id());
        return true;
    }
    /**
     * Drives the match challenge. Souls are paid once (one reward key per challenge and player) when the reveal has
     * played and every match is known; resurrections apply at the same moment; then the match continues.
     */
    /** An AI verdict changed a player's own list (counted, or crossed out as wrong): only that phone gets it now. */
    private void pushTouched(Room room,com.finalanswer.server.game.thinkordie.ThinkOrDieSession t){
        for(String id:t.takeTouched())for(Member m:room.members.values())if(m.id.equals(id)&&m.peer!=null)m.peer.send(Protocol.event("THINK_OR_DIE_UPDATED","",snapshot(room,m,false)));
    }
    private void tickChallenge(Room room){
        var t=room.challenge;t.connected(room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).toList());
        boolean changed=t.tick(now());pushTouched(room,t);
        if(t.phase().ordinal()>=com.finalanswer.server.game.thinkordie.ThinkOrDieSession.Phase.ROUND_RESULTS.ordinal()&&!t.paid){
            t.paid=true;
            for(Member m:room.members.values()){var p=t.player(m.id);if(p==null||p.roundPoints<=0)continue;
                room.souls.reward(m.id,p.roundPoints,"THINK_OR_DIE","tod-match/"+t.id);
                m.score=(int)Math.min(Integer.MAX_VALUE,(long)m.score+p.roundPoints);room.quizEarned.merge(m.id,p.roundPoints,Integer::sum);}
            for(String id:t.takeRevivals())for(Member m:room.members.values())if(m.id.equals(id)&&!m.alive){m.alive=true;m.revivalPending=false;if(room.game!=null)room.game.participants.add(m.id);System.out.println("[think-or-die] "+m.name+" resurrected in the match");}
            broadcast(room,"SOULS_UPDATED");changed=true;
        }
        if(t.phase()==com.finalanswer.server.game.thinkordie.ThinkOrDieSession.Phase.COMPLETED){
            room.challenge=null;GameSession g=room.game;
            if(g!=null&&onlyChallenges()>0){
                if(startOnlyChallenge(room))broadcast(room,"THINK_OR_DIE_STARTED");
                else{g.finish("COMPLETED",now());broadcast(room,"GAME_FINISHED");}
                return;
            }
            if(g!=null&&g.phase==Phase.RESULTS){g.next(now());broadcast(room,g.phase==Phase.GAME_FINISHED?"GAME_FINISHED":"QUESTION_STARTED");}
            else broadcast(room,"THINK_OR_DIE_ENDED");
            return;
        }
        if(changed)broadcast(room,"THINK_OR_DIE_UPDATED");
        else if(t.liveDirty&&now()-room.thinkOrDieLiveAt>=160&&room.host.peer!=null){t.liveDirty=false;room.thinkOrDieLiveAt=now();room.host.peer.send(Protocol.event("THINK_OR_DIE_UPDATED","",snapshot(room,room.host,false)));}
    }
    private static void requireFinalSecond(Room room,JsonObject data){if(room.finalSecond==null||!room.finalSecond.id.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_FS_SESSION");}
    private boolean tickFinalSecond(Room room){
        var f=room.finalSecond;boolean changed=f.tick(now());
        if(!changed&&f.phase()==FinalSecondSession.Phase.RUNNING)changed=f.everyoneStopped(room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).toList(),now());
        if(!f.eliminationApplied&&!f.results().isEmpty()){f.eliminationApplied=true;for(var r:f.results())if(r.eliminated())for(Member m:room.members.values())if(m.id.equals(r.playerId()))m.alive=false;changed=true;}
        return changed;
    }
    private static void requireForgotten(Room room,JsonObject data){if(room.forgotten==null||!room.forgotten.id.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_ROOM_SESSION");}
    /** Advance the forgotten room; on the first scored tick add each player's points to their room score. */
    private boolean tickForgotten(Room room){
        var f=room.forgotten;boolean wasScored=f.scored();boolean changed=f.tick(now());
        if(!changed&&f.phase()==ForgottenRoomSession.Phase.ANSWER_PHASE)changed=f.everyoneAnswered(room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).toList(),now());
        if(!wasScored&&f.scored())for(Member m:room.members.values()){var r=f.results().get(m.id);if(r!=null)m.score+=r.points();}
        return changed;
    }
    private static void requireCards(Room room,JsonObject data){if(room.cards==null||!room.cards.id.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_CARDS_SESSION");}
    private void lastCommandCommand(Room room,Member member,Peer peer,Message message){
        JsonObject data=message.payload();requireRoomCode(room,data);
        if(message.type().equals("START_LAST_COMMAND")){
            requireHost(member);
            if(!data.keySet().equals(Set.of("roomCode","sessionId","seed"))||!room.lobbyId.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_LAST_COMMAND_SESSION");
            if(room.game!=null||room.impostor!=null||room.cursed!=null||(room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null))throw new Failure(409,"GAME_ALREADY_STARTED");
            if(room.members.isEmpty())throw new Failure(409,"NOT_ENOUGH_PLAYERS");
            if(room.members.values().stream().anyMatch(m->m.peer==null||m.left))throw new Failure(409,"PLAYER_OFFLINE");
            long seed;try{seed=Long.parseLong(Protocol.string(data,"seed"));}catch(NumberFormatException e){throw new Failure(400,"INVALID_LAST_COMMAND_SEED");}
            room.lastCommand=new LastCommandSession(seed);room.lastCommand.hostId=member.id;
            if(room.members.size()==1){room.lastCommand.soloHost=member.id;room.lastCommand.mirror=room.members.values().iterator().next().id;}
            System.out.println("[last-command] start room="+room.code+" players="+room.members.size()+(room.members.size()==1?" solo":"")+(LastCommandSession.DEBUG?" debug":""));
            JsonObject start=new JsonObject();for(var e:Map.of("roomCode",room.code,"sessionId",room.lastCommand.id,"element","CODE_PANEL","action","START_GAME","value","").entrySet())start.addProperty(e.getKey(),e.getValue());
            room.lastCommand.action(member.id,true,UUID.randomUUID().toString(),start,now());room.lastCommand.registerActors(allMembers(room).stream().map(m->m.id).toList(),now());broadcast(room,"LAST_COMMAND_STARTED");
        }else{
            if(room.lastCommand==null&&room.cards==null||!room.lastCommand.id.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_LAST_COMMAND_SESSION");
            if(message.type().equals("END_LAST_COMMAND")){requireHost(member);if(!data.keySet().equals(Set.of("roomCode","sessionId")))throw new Failure(400,"INVALID_LAST_COMMAND_ACTION");room.lastCommand=null;room.lobbyId=UUID.randomUUID().toString();broadcast(room,"LAST_COMMAND_ENDED");}
            else {if(room.host.peer==null&&!room.lastCommand.development)throw new Failure(409,"HOST_DISCONNECTED");if(room.lastCommand.action(member.id,member.host,message.requestId(),data,now())){room.lastCommand.registerActors(allMembers(room).stream().map(m->m.id).toList(),now());broadcast(room,"LAST_COMMAND_UPDATED");}}
        }
        reply(peer,room,member,message);
    }
    private void requireRoomCode(Room room,JsonObject data){if(!room.code.equals(Protocol.string(data,"roomCode")))throw new Failure(409,"WRONG_ROOM");}
    private void cursedCommand(Room room,Member member,Peer peer,Message message){
        var data=message.payload();String type=message.type();
        Set<String> fields=switch(type){
            case "CURSED_HIDE" -> Set.of("roomCode","sessionId","boxId");
            case "CURSED_SELECT" -> Set.of("roomCode","sessionId","turnId","boxId");
            case "CURSED_FIRE" -> Set.of("roomCode","sessionId","turnId","boxId","shotNumber");
            case "CURSED_SHOT_STARTED","CURSED_SHOT_IMPACT","CURSED_SHOT_COMPLETE" -> Set.of("roomCode","sessionId","shotId");
            case "START_CURSED_BOXES","CURSED_SCENE_READY","CURSED_RETURN_TO_LOBBY" -> Set.of("roomCode","sessionId");
            default -> throw new Failure(400,"INVALID_CURSED_ACTION");
        };
        if(!data.keySet().equals(fields)||!room.code.equals(Protocol.string(data,"roomCode")))throw new Failure(400,"INVALID_CURSED_ACTION");
        if(type.equals("START_CURSED_BOXES")){
            requireHost(member);
            if(!room.lobbyId.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_CURSED_SESSION");
            if(room.game!=null||room.impostor!=null||room.cursed!=null)throw new Failure(409,"GAME_ALREADY_STARTED");
            if(room.members.size()<2)throw new Failure(409,"NOT_ENOUGH_PLAYERS");
            if(room.members.values().stream().anyMatch(m->m.peer==null||m.left))throw new Failure(409,"PLAYER_OFFLINE");
            room.cursed=new CursedBoxesSession(room.members.values().stream().map(m->new CursedBoxesSession.Player(m.id,m.name,m.characterId)).toList(),random);
            broadcast(room,"CURSED_BOXES_STARTED");reply(peer,room,member,message);return;
        }
        var mini=room.cursed;
        if(mini==null||!mini.id.equals(Protocol.string(data,"sessionId")))throw new Failure(409,"STALE_CURSED_SESSION");
        if(type.equals("CURSED_RETURN_TO_LOBBY")){
            requireHost(member);
            if(room.game!=null){
                if(!mini.finished())throw new Failure(409,"CURSED_IN_PROGRESS");
                for(Member player:room.members.values())if(mini.eliminatedPlayers().contains(player.id))player.alive=false;
                room.game.retainParticipants(room.members.values().stream().filter(m->!m.host&&!m.left).map(m->m.id).collect(java.util.stream.Collectors.toSet()));
                if(!startChallenge(room))room.game.next(now());
            }else room.lobbyId=UUID.randomUUID().toString();
            room.cursed=null;broadcast(room,"CURSED_BOXES_ENDED");reply(peer,room,member,message);return;
        }
        if(type.equals("CURSED_SCENE_READY")){
            requireHost(member);mini.ready(true,now());broadcast(room,"CURSED_BOXES_READY");reply(peer,room,member,message);return;
        }
        if(type.startsWith("CURSED_SHOT_")){
            requireHost(member);String shot=Protocol.string(data,"shotId");if(shot.isBlank())throw new Failure(400,"INVALID_CURSED_ACTION");
            switch(type){case "CURSED_SHOT_STARTED"->mini.started(shot,now());case "CURSED_SHOT_IMPACT"->mini.impact(shot,now());case "CURSED_SHOT_COMPLETE"->mini.complete(shot,now());default->throw new Failure(400,"INVALID_CURSED_ACTION");}
            broadcast(room,type.equals("CURSED_SHOT_IMPACT")?"CURSED_BOX_REVEALED":type.equals("CURSED_SHOT_COMPLETE")?"CURSED_SHOT_RESOLVED":"CURSED_SHOT_STARTED");reply(peer,room,member,message);return;
        }
        if(member.host||member.left)throw new Failure(403,"NOT_A_PLAYER");
        if(room.host.peer==null)throw new Failure(409,"CURSED_NOT_READY");
        if(type.equals("CURSED_HIDE")){
            mini.hide(member.id,cursedNumber(data,"boxId",0,15));broadcast(room,"CURSED_HIDING_UPDATED");reply(peer,room,member,message);return;
        }
        int turn=cursedNumber(data,"turnId",1,8),box=cursedNumber(data,"boxId",0,15);
        if(type.equals("CURSED_SELECT")){
            mini.select(member.id,turn,box);broadcast(room,"CURSED_SELECTION_UPDATED");reply(peer,room,member,message);
        }else{
            mini.fire(member.id,message.requestId(),turn,box,cursedNumber(data,"shotNumber",1,2),now());
            peer.send(Protocol.event("CURSED_SHOT_ACCEPTED",message.requestId(),snapshot(room,member,false)));broadcast(room,"CURSED_SHOT_QUEUED");
        }
    }
    /** Server-only assignment hook. No wire command or automatic participant-selection policy. */
    public synchronized String installImpostorSession(String code,List<String> activeIds) {
        Room room=find(code);
        if(room.game!=null || room.impostor!=null || room.cursed!=null || (room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null))throw new Failure(409,"GAME_ALREADY_STARTED");
        Set<String> available=new HashSet<>();
        room.members.values().stream().filter(m->m.peer!=null&&!m.left).forEach(m->available.add(m.id));
        if(!available.containsAll(activeIds))throw new Failure(400,"INVALID_IMPOSTOR_PARTICIPANTS");
        room.impostor=new ImpostorSession(room.id,activeIds,room.impostorSettings);
        broadcast(room,"IMPOSTOR_SESSION_READY");
        return room.impostor.id;
    }
    /** Starts real rounds using an explicit, validated roster. No public player/host start command. */
    public synchronized String startImpostorGame(String code,List<String> activeIds) {
        // Prepare hidden state before installation, so invalid word configuration cannot strand a room.
        Room room=find(code);
        if(room.game!=null || room.impostor!=null || room.cursed!=null || (room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null))throw new Failure(409,"GAME_ALREADY_STARTED");
        Set<String> available=new HashSet<>();
        room.members.values().stream().filter(m->m.peer!=null&&!m.left).forEach(m->available.add(m.id));
        if(!available.containsAll(activeIds))throw new Failure(400,"INVALID_IMPOSTOR_PARTICIPANTS");
        var session=new ImpostorSession(room.id,activeIds,room.impostorSettings);
        session.begin(impostorWords.forLanguage(room.language),random,now());room.impostor=session;room.impostorRoster=List.copyOf(activeIds);
        broadcast(room,"IMPOSTOR_STARTED");return session.id;
    }
    /** Trusted orchestration, only after the matching clue reveal. Not exposed to host/player commands. */
    public synchronized void startPreliminarySuspicion(String code,String sessionId,int round) {
        Room room=find(code);
        if(room.impostor==null || !room.impostor.id.equals(sessionId))throw new Failure(409,"STALE_SUSPICION");
        Set<String> eligible=new LinkedHashSet<>();
        room.members.values().stream().filter(m->m.peer!=null&&!m.left).forEach(m->eligible.add(m.id));
        room.impostor.startSuspicion(round,eligible,now());
        broadcast(room,"SUSPICION_STARTED");
    }

    private void validateImpostorRoster(Room room,List<String> ids){
        if((ids.size()!=3&&ids.size()!=4) || new HashSet<>(ids).size()!=ids.size())throw new Failure(400,"INVALID_IMPOSTOR_PARTICIPANTS");
        Set<String> online=new HashSet<>();room.members.values().stream().filter(m->m.peer!=null&&!m.left).forEach(m->online.add(m.id));
        if(!online.containsAll(ids))throw new Failure(409,"IMPOSTOR_PARTICIPANT_OFFLINE");
    }
    private void reply(Peer peer,Room room,Member member,Message message) {
        peer.send(Protocol.event("STATE",message.requestId(),snapshot(room,member,false)));
    }
    /**
     * The one entry point for granting SOULS from game rules (mini-games will call it with their own amounts once
     * decided). Idempotent per reward key. @return SOULS actually granted
     */
    public synchronized long rewardPlayer(String code,String playerId,long amount,String reason,String rewardKey){
        Room room=find(code);if(room.members.values().stream().noneMatch(m->m.id.equals(playerId)&&!m.host))throw new Failure(403,"NOT_A_PLAYER");
        long granted=room.souls.reward(playerId,amount,reason,rewardKey);if(granted>0)broadcast(room,"SOULS_UPDATED");return granted;
    }
    /** Trusted future rule hook. Restore only before an answer timer, never during a minigame/result. */
    public synchronized boolean revivePlayer(String code,String playerId){
        Room room=find(code);Member player=room.members.values().stream().filter(p->p.id.equals(playerId)).findFirst().orElse(null);
        if(player==null||player.host||player.left)throw new Failure(403,"NOT_A_PLAYER");
        if(room.cursed!=null||room.impostor!=null||room.game==null||room.game.phase!=Phase.QUESTION_PRESENTATION)throw new Failure(409,"REVIVAL_NOT_READY");
        if(player.alive)return false;
        room.game.participants.add(player.id);player.alive=true;broadcast(room,"PLAYER_REVIVED");return true;
    }
    /** Server-side continuation point. The immutable outcome survives entering the main game. */
    public synchronized com.erni.finalanswer.gameplay.impostor.ImpostorMatchResult completedImpostorResult(String code) {
        return find(code).lastImpostorResult;
    }

    public synchronized void tick() {
        for(Room room:rooms.values())if(room.lastCommand!=null&&room.lastCommand.timeout(now()))broadcast(room,"LAST_COMMAND_UPDATED");
        for(Room room:rooms.values())if(room.cards!=null&&room.cards.tick(now()))broadcast(room,"CARDS_UPDATED");
        for(Room room:rooms.values())if(room.forgotten!=null&&tickForgotten(room))broadcast(room,"FORGOTTEN_ROOM_UPDATED");
        for(Room room:rooms.values())if(room.finalSecond!=null&&tickFinalSecond(room))broadcast(room,"FINAL_SECOND_UPDATED");
        for(Room room:new ArrayList<>(rooms.values())) {
            // Detect half-open sockets even when the transport has not reported a close.
            for(Member member:allMembers(room))if(room.game==null && room.impostor==null && room.cursed==null && room.lastCommand==null&&room.cards==null&&room.forgotten==null&&room.finalSecond==null&&room.rareMinds==null&&room.thinkOrDie==null&&room.breach==null && member.peer!=null && now()-member.seen>45_000){
                disconnectMember(member,"CONNECTION_LOST");broadcast(room,"PLAYER_LEFT");
            }
            // Host heartbeat keeps an unconfirmed CREATE -> GENERATE room alive too.
            if(room.host.peer==null && now()-room.host.seen>120_000) { closeRoom(room,"HOST_DISCONNECTED"); continue; }
            for(Member member:new ArrayList<>(room.members.values())) {
                if(room.game==null && room.impostor==null && room.cursed==null && room.lastCommand==null&&room.cards==null&&room.forgotten==null&&room.finalSecond==null&&room.rareMinds==null&&room.thinkOrDie==null&&room.breach==null && member.peer==null && now()-member.seen>600_000) {
                    room.members.remove(member.token); broadcast(room,"PLAYER_LEFT");
                }
            }
            tickRoom(room);
        }
    }
    /** THE BROKEN ELEVATOR — THE BROKEN VALVES: one independent, server-authoritative machine per player. */
    private void pressureCommand(Room room,Member member,Peer peer,Message message){
        JsonObject data=message.payload();
        if(member.host)throw new Failure(403,"NOT_A_PLAYER");
        if(message.type().equals("PRESSURE_START")){
            if(!Set.of("roomCode").containsAll(data.keySet()))throw new Failure(400,"INVALID_PRESSURE_ACTION");
            var current=room.pressure.get(member.id);
            if(current==null||current.outcome()!=com.erni.finalanswer.gameplay.elevator.PressurePuzzle.Outcome.RUNNING)
                room.pressure.put(member.id,new com.erni.finalanswer.gameplay.elevator.PressurePuzzle(com.erni.finalanswer.gameplay.elevator.PressureGenerator.generate(random.nextLong(),room.difficulty),now(),room.difficulty.pressureMs));
            reply(peer,room,member,message);return;
        }
        // actions only: the client can never send pressure, time, a fault or an outcome
        if(!data.keySet().equals(Set.of("action","seq"))&&!data.keySet().equals(Set.of("roomCode","action","seq")))throw new Failure(400,"INVALID_PRESSURE_ACTION");
        var puzzle=room.pressure.get(member.id);if(puzzle==null)throw new Failure(409,"NO_PRESSURE_PUZZLE");
        com.erni.finalanswer.gameplay.elevator.PressurePuzzle.Action action;long seq;
        try{action=com.erni.finalanswer.gameplay.elevator.PressurePuzzle.Action.valueOf(Protocol.string(data,"action"));seq=data.get("seq").getAsLong();}
        catch(RuntimeException e){throw new Failure(400,"INVALID_PRESSURE_ACTION");}
        try{puzzle.apply(action,seq,now());}catch(IllegalStateException e){pressureOutcome(room,member,puzzle);throw new Failure(409,e.getMessage());}
        pressureOutcome(room,member,puzzle);
        reply(peer,room,member,message);
    }
    private void pressureOutcome(Room room,Member member,com.erni.finalanswer.gameplay.elevator.PressurePuzzle puzzle){
        if(puzzle.outcome()==com.erni.finalanswer.gameplay.elevator.PressurePuzzle.Outcome.STABILIZED&&!puzzle.rewarded){puzzle.rewarded=true;member.elevatorRepairs++;cageResult(room,member,"pressure",true);}
        if(puzzle.outcome()==com.erni.finalanswer.gameplay.elevator.PressurePuzzle.Outcome.FAILED&&!puzzle.rewarded){puzzle.rewarded=true;member.elevatorPenalties++;member.cageFailAt=now();cageResult(room,member,"pressure",false);}
    }
    private Map<String,Object> pressureView(com.erni.finalanswer.gameplay.elevator.PressurePuzzle p){
        var c=p.config();Map<String,Object> v=new LinkedHashMap<>();
        v.put("puzzleId",Long.toString(c.seed()));v.put("pressure",p.pressure());v.put("at",p.startedAt()+p.elapsed());v.put("drift",p.drift());
        v.put("safeLow",c.safeLow());v.put("safeHigh",c.safeHigh());v.put("fine",p.fine());v.put("bypass",p.bypass());v.put("emergencyUsed",p.emergencyUsed());
        v.put("diagnosing",p.diagnosing());v.put("diagnosticReadyAt",p.diagnosticReadyAt());v.put("code",p.code()); // the fault itself is never sent before a TEST
        v.put("surgeWarning",p.surgeWarning());v.put("surgeAt",p.surgeAt());v.put("surged",p.surged());
        v.put("clamped",p.clamped());v.put("noiseAt",p.lastNoiseAt());v.put("noise",p.lastNoise());v.put("faults",p.diagnosed()?(p.config().second()==null?1:2):0);
        v.put("verifyMs",p.verifyMs());v.put("safeState",p.safeState());v.put("startedAt",p.startedAt());v.put("deadline",p.deadline());
        v.put("outcome",p.outcome().name());v.put("failReason",p.failReason());v.put("finishedAt",p.finishedAt());v.put("lastSeq",p.lastSeq());
        var e=p.lastEffect();if(e!=null)v.put("effect",Map.of("seq",e.seq(),"action",e.action().name(),"delta",e.delta(),"jammed",e.jammed()));
        return v;
    }
    /** THE BROKEN ELEVATOR — THE UNSTABLE FORMULA: one independent laboratory per player; the recipe never leaves the server. */
    private void formulaCommand(Room room,Member member,Peer peer,Message message){
        JsonObject data=message.payload();
        if(member.host)throw new Failure(403,"NOT_A_PLAYER");
        if(message.type().equals("FORMULA_START")){
            if(!Set.of("roomCode").containsAll(data.keySet()))throw new Failure(400,"INVALID_FORMULA_ACTION");
            var current=room.formula.get(member.id);
            if(current==null||current.outcome()!=com.erni.finalanswer.gameplay.elevator.FormulaPuzzle.Outcome.RUNNING)
                room.formula.put(member.id,new com.erni.finalanswer.gameplay.elevator.FormulaPuzzle(com.erni.finalanswer.gameplay.elevator.FormulaGenerator.generate(random.nextLong(),room.difficulty),now(),room.difficulty.formulaMs));
            reply(peer,room,member,message);return;
        }
        var keys=new HashSet<>(data.keySet());keys.remove("roomCode");
        if(!keys.equals(Set.of("action","seq"))&&!keys.equals(Set.of("action","seq","reagent")))throw new Failure(400,"INVALID_FORMULA_ACTION");
        var puzzle=room.formula.get(member.id);if(puzzle==null)throw new Failure(409,"NO_FORMULA_PUZZLE");
        com.erni.finalanswer.gameplay.elevator.FormulaPuzzle.Action action;com.erni.finalanswer.gameplay.elevator.Formula.Reagent reagent=null;long seq;
        try{action=com.erni.finalanswer.gameplay.elevator.FormulaPuzzle.Action.valueOf(Protocol.string(data,"action"));seq=data.get("seq").getAsLong();
            if(data.has("reagent"))reagent=com.erni.finalanswer.gameplay.elevator.Formula.Reagent.valueOf(Protocol.string(data,"reagent"));}
        catch(RuntimeException e){throw new Failure(400,"INVALID_FORMULA_ACTION");}
        if((action==com.erni.finalanswer.gameplay.elevator.FormulaPuzzle.Action.DISPENSE)!=(reagent!=null))throw new Failure(400,"INVALID_FORMULA_ACTION");
        puzzle.apply(action,reagent,seq,now());formulaOutcome(room,member,puzzle);
        reply(peer,room,member,message);
    }
    private void formulaOutcome(Room room,Member member,com.erni.finalanswer.gameplay.elevator.FormulaPuzzle p){
        if(p.rewarded)return;
        if(p.outcome()==com.erni.finalanswer.gameplay.elevator.FormulaPuzzle.Outcome.STABILIZED){p.rewarded=true;member.elevatorRepairs++;cageResult(room,member,"formula",true);}
        else if(p.outcome()==com.erni.finalanswer.gameplay.elevator.FormulaPuzzle.Outcome.FAILED){p.rewarded=true;member.elevatorPenalties++;member.cageFailAt=now();cageResult(room,member,"formula",false);}
    }
    /** THE HELL CAGE: the phone tells the room which machine it is on; the wire panel (client-side rules) also reports its result */
    private void cageReport(Room room,Member member,Peer peer,Message message){
        JsonObject data=message.payload(); if(member.host)throw new Failure(403,"NOT_A_PLAYER");
        // a report still in flight when the shift closed must not count towards the next game
        if(!room.webGame.equals("broken-elevator")){reply(peer,room,member,message);return;}
        String kind=data.has("kind")?Protocol.string(data,"kind"):"";if(!Set.of("wire","pressure","formula","lock","bomb").contains(kind))throw new Failure(400,"INVALID_CAGE_REPORT");
        int task=data.has("task")?Math.max(1,Math.min(99,data.get("task").getAsInt())):1; member.cageKind=kind; member.cageTask=task;
        String result=data.has("result")?Protocol.string(data,"result"):"";
        if(kind.equals("wire")&&result.equals("OK")){member.elevatorRepairs++;cageResult(room,member,"wire",true);}
        else if(kind.equals("wire")&&result.equals("FAIL")){member.elevatorPenalties++;member.cageFailAt=now();cageResult(room,member,"wire",false);}
        else if(!result.isEmpty())throw new Failure(400,"INVALID_CAGE_REPORT");
        reply(peer,room,member,message);
    }
    /** THE HELL CAGE — THE HOST'S SUITCASE: one per player per shift; reconnects get the same suitcase back (never regenerated). */
    private void bombCommand(Room room,Member member,Peer peer,Message message){
        JsonObject data=message.payload(); if(member.host)throw new Failure(403,"NOT_A_PLAYER");
        if(message.type().equals("BOMB_START")){
            if(!Set.of("roomCode","module").containsAll(data.keySet()))throw new Failure(400,"INVALID_BOMB_ACTION");
            var current=room.bomb.get(member.id);
            if(current==null||current.outcome()!=com.erni.finalanswer.gameplay.elevator.BombPuzzle.Outcome.RUNNING&&room.shift==null){
                var forced=data.has("module")?com.erni.finalanswer.gameplay.elevator.BombPuzzle.parseList(Protocol.string(data,"module")):null; long limit=room.shift!=null&&room.shift.kind().equals("bomb")?room.shift.roundLimit():room.difficulty.bombMs;
                room.bomb.put(member.id,new com.erni.finalanswer.gameplay.elevator.BombPuzzle(random.nextLong(),room.difficulty,forced,now(),limit));}
            reply(peer,room,member,message);return;
        }
        var keys=new HashSet<>(data.keySet());keys.remove("roomCode"); boolean decode=keys.equals(Set.of("action","seq","text"))&&"DECODE".equals(Protocol.string(data,"action"));
        if(!decode&&!keys.equals(Set.of("action","seq"))&&!keys.equals(Set.of("action","seq","arg")))throw new Failure(400,"INVALID_BOMB_ACTION");
        var p=room.bomb.get(member.id);if(p==null)throw new Failure(409,"NO_BOMB_PUZZLE");
        if(decode){try{p.decode(Protocol.string(data,"text"),data.get("seq").getAsLong(),now());}catch(RuntimeException e){throw new Failure(400,"INVALID_BOMB_ACTION");}bombOutcome(room,member,p);reply(peer,room,member,message);return;}
        try{p.apply(Protocol.string(data,"action"),data.has("arg")?data.get("arg").getAsInt():-1,data.get("seq").getAsLong(),now());}catch(RuntimeException e){throw new Failure(400,"INVALID_BOMB_ACTION");}
        bombOutcome(room,member,p); reply(peer,room,member,message);
    }
    private void bombOutcome(Room room,Member member,com.erni.finalanswer.gameplay.elevator.BombPuzzle p){
        if(p.rewarded)return;
        if(p.outcome()==com.erni.finalanswer.gameplay.elevator.BombPuzzle.Outcome.DEFUSED){p.rewarded=true;member.elevatorRepairs++;cageResult(room,member,"bomb",true);}
        else if(p.outcome()==com.erni.finalanswer.gameplay.elevator.BombPuzzle.Outcome.DETONATED){p.rewarded=true;member.elevatorPenalties++;member.cageFailAt=now();cageResult(room,member,"bomb",false);}
    }
    private Map<String,Object> bombView(com.erni.finalanswer.gameplay.elevator.BombPuzzle p){ Map<String,Object> v=new LinkedHashMap<>();
        v.put("armed",p.armed.stream().map(Enum::name).toList());v.put("neutralised",p.neutralised().stream().map(Enum::name).toList());v.put("stage",p.stage().name());v.put("strikes",p.strikes());v.put("strikesAllowed",p.strikesAllowed());v.put("startedAt",p.startedAt());v.put("deadline",p.deadline());
        v.put("outcome",p.outcome().name());v.put("failReason",p.failReason());v.put("finishedAt",p.finishedAt());v.put("lastSeq",p.lastSeq());v.put("puzzleId",Long.toHexString(p.seed));v.put("cut",List.copyOf(p.cut()));
        if(p.wires!=null){var w=p.wires;Map<String,Object> m=new LinkedHashMap<>();m.put("n",w.n);m.put("seal",w.seal.name());m.put("redirect",w.redirect);m.put("letters",w.letters);m.put("end",w.end);m.put("color",w.color);m.put("layer",w.layer);m.put("bends",w.bends);v.put("wires",m);}
        if(p.links!=null){v.put("links",Map.of("n",p.links.n,"red",p.probe()[0],"black",p.probe()[1],"reading",p.reading()));} // the hidden graph itself never leaves the server
        if(p.xray!=null)v.put("xray",Map.of("stamp",p.xray.stamp,"cans",p.xray.cans.stream().map(c->Map.of("core",c.core().name(),"needles",c.needles(),"ring",c.ring())).toList()));
        if(p.laser!=null){var g=p.laser;v.put("laser",Map.of("emitter",g.emitterRow,"mirrors",g.mirrors,"baffles",g.baffles,"sensors",g.sensors.stream().map(e->List.of(e.side(),e.index())).toList(),"state",g.state(),"hit",g.hit(g.state())));}
        if(p.thermal!=null)v.put("thermal",Map.of("stamp",p.thermal.stamp.name(),"caps",p.thermal.caps.stream().map(c->Map.of("temp",c.temp(),"pattern",c.pattern().name(),"symbol",c.symbol().name())).toList()));
        if(p.cipher!=null)v.put("cipher",Map.of("mode",p.cipher.mode.name(),"shown",p.cipher.shown(),"length",p.cipher.word.length()));
        var e=p.lastEvent();if(e!=null)v.put("event",Map.of("seq",e.seq(),"type",e.type(),"detail",e.detail()));
        return v; } // the solution never leaves the server
    private void tickBomb(Room room){
        for(var e:room.bomb.entrySet()){ var p=e.getValue(); boolean changed=p.advance(now()); Member m=room.members.values().stream().filter(x->x.id.equals(e.getKey())).findFirst().orElse(null);if(m==null)continue;
            bombOutcome(room,m,p); if((changed||p.outcome()==com.erni.finalanswer.gameplay.elevator.BombPuzzle.Outcome.RUNNING&&now()-p.sentAt>=1000)&&m.peer!=null){p.sentAt=now();m.peer.send(Protocol.event("BOMB_UPDATED","",snapshot(room,m,false)));} }
    }
    private void cageResult(Room room,Member member,String kind,boolean ok){ if(room.shift!=null&&room.shift.report(member.id,kind,ok,now()))broadcast(room,"CAGE_UPDATE"); }
    private Map<String,Object> cageCell(com.erni.finalanswer.gameplay.elevator.CageShift.Cage c){
        return Map.of("height",Math.round(c.height*10)/10.0,"fails",c.fails,"repairs",c.repairs,"outcome",c.outcome.name(),"dead",c.dead,"deadAt",c.deadAt,"failAt",c.failAt,"blown",c.blown); }
    private Map<String,Object> cageShiftView(Room room){ var sh=room.shift; Map<String,Object> v=new LinkedHashMap<>();
        v.put("phase",sh.phase().name());v.put("round",sh.round());v.put("rounds",sh.kinds.size());v.put("kind",sh.kind());v.put("kinds",sh.kinds);v.put("phaseStart",sh.phaseStart());v.put("phaseEnd",sh.phaseEnd()==Long.MAX_VALUE?-1:sh.phaseEnd());
        v.put("roundLimit",sh.roundLimit());v.put("startM",com.erni.finalanswer.gameplay.elevator.CageShift.START_M);v.put("difficulty",sh.difficulty.name()); return v; }
    /** read-only feed for the host's HELL CAGE screen (HTTP poll with the host token; never touches the host's socket) */
    private void crocodileMoved(Room room){
        var points=room.croc.results();
        if(!points.isEmpty())award(room,points);
        broadcast(room,"ROOM_UPDATED");
    }
    private void closeCroc(Room room){
        var points=room.croc.results();
        room.croc=null;room.webGame="";room.webGameId="";room.lobbyId=UUID.randomUUID().toString();
        broadcast(room,"WEB_GAME_CLOSED");
        if(!points.isEmpty())publishSummary(room,points,"CROCODILE");
    }
    private void openCroc(Room room,String lobby){
        if(!room.webGame.isEmpty()||room.game!=null||room.impostor!=null||room.cursed!=null||
           room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||
           room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null||!room.lobbyId.equals(lobby))
            throw new Failure(409,"STALE_CROC_MATCH");
        var seats=room.members.values().stream().filter(m->m.peer!=null&&!m.left)
            .map(m->new CrocodileMatch.Seat(m.id,m.name,m.characterId)).toList();
        room.croc=new CrocodileMatch(seats,random,now());
        room.webGame="crocodile";room.webGameId=UUID.randomUUID().toString();
        broadcast(room,"WEB_GAME_OPENED");
    }
    /** The native host retains its WebSocket. The embedded screen never replaces it. */
    public synchronized String crocodileScreen(String code,String token,String action,String session){
        Room room=find(code);
        if(!same(room.host.token,token))throw new Failure(403,"NOT_HOST");
        if("start".equals(action))openCroc(room,session);
        else if("close".equals(action)){
            if(room.croc==null||!room.webGameId.equals(session))throw new Failure(409,"STALE_CROC_MATCH");
            closeCroc(room);
        }else if(!action.isEmpty())throw new Failure(400,"INVALID_CROC_MOVE");
        Map<String,Object> screen=new LinkedHashMap<>();
        screen.put("code",room.code);screen.put("host",true);screen.put("serverTime",now());
        screen.put("lobbyId",room.lobbyId);screen.put("webGameId",room.webGameId);
        if(room.croc!=null)screen.put("croc",room.croc.view());
        else screen.put("players",room.members.values().stream().filter(m->m.peer!=null&&!m.left)
            .map(m->Map.of("name",m.name,"connectionStatus","ONLINE")).toList());
        return json(screen);
    }
    /** Host big screen (browser) watches the race over HTTP polling, so it never steals the desktop host's socket. */
    public synchronized String raceView(String code,String token,boolean close){
        Room room=find(code); if(!same(room.host.token,token))throw new Failure(403,"NOT_HOST");
        if(close&&room.webGame.equals("race")){room.webGame="";room.webGameId="";room.race.clear();room.raceSession=null;room.lobbyId=UUID.randomUUID().toString();broadcast(room,"WEB_GAME_CLOSED");}
        Map<String,Object> v=new LinkedHashMap<>(); v.put("serverTime",now()); v.put("code",room.code); v.put("selfId",room.host.id); v.put("host",true); v.put("webGame",room.webGame);
        if(room.webGame.equals("race"))v.put("race",Map.of("map",room.raceMap,"seed",room.raceSeed,"startAt",room.raceStart,"id",room.webGameId));
        if(room.raceSession!=null)v.put("run",room.raceSession.snapshot(now()));
        List<Map<String,Object>> ps=new ArrayList<>();for(Member m:room.members.values()){if(m.left)continue;ps.add(Map.of("id",m.id,"nickname",m.name,"characterId",m.characterId,"connectionStatus",m.peer==null?"OFFLINE":"ONLINE"));}
        v.put("players",ps);Map<String,Object> runners=new LinkedHashMap<>();for(var e:room.race.entrySet())runners.put(e.getKey(),e.getValue());v.put("runners",runners);
        return Protocol.JSON.toJson(v);
    }
    public synchronized String cageView(String code,String token){
        Room room=find(code); if(!same(room.host.token,token))throw new Failure(403,"NOT_HOST");
        Map<String,Object> v=new LinkedHashMap<>(); long now=now(); v.put("now",now); v.put("startedAt",room.webGameAt); v.put("active",room.webGame.equals("broken-elevator"));
        v.put("difficulty",room.difficulty.name()); v.put("language",room.language); v.put("roomCode",room.code);
        List<Map<String,Object>> ps=new ArrayList<>();
        for(Member m:room.members.values()){ if(m.left)continue; Map<String,Object> p=new LinkedHashMap<>();
            p.put("id",m.id);p.put("name",m.name);p.put("characterId",m.characterId);p.put("online",m.peer!=null);p.put("repairs",m.elevatorRepairs);p.put("penalties",m.elevatorPenalties);
            p.put("kind",m.cageKind);p.put("task",m.cageTask);p.put("failAt",m.cageFailAt);
            var pz=room.pressure.get(m.id); if(pz!=null&&m.cageKind.equals("pressure"))p.put("psi",Math.round(pz.pressure()));
            var bz=room.bomb.get(m.id); if(bz!=null&&m.cageKind.equals("bomb")){p.put("bomb",bz.neutralised().size()+"/"+bz.armed.size());p.put("bombEnd",bz.deadline());p.put("bombTries",Math.max(0,bz.strikesAllowed()-bz.strikes()));p.put("bombState",bz.outcome().name());} // host screen: mechanisms defused
            if(room.shift!=null){room.shift.add(m.id);p.put("cage",cageCell(room.shift.cages.get(m.id)));}
            ps.add(p);}
        if(room.shift!=null){room.shift.advance(now);v.put("shift",cageShiftView(room));} v.put("players",ps); return json(v);
    }
    private Map<String,Object> formulaView(com.erni.finalanswer.gameplay.elevator.FormulaPuzzle p){
        var s=p.sample();Map<String,Object> v=new LinkedHashMap<>();
        v.put("sampleId",s.id());v.put("family",s.family().name());v.put("symbol",s.family().symbol);v.put("cls",s.cls());v.put("reaction",s.reaction().name());
        v.put("polarity",s.polarity().name());v.put("concentration",s.concentration().name());v.put("unstable",s.unstable()==null?"":s.unstable().name());
        v.put("doses",p.doses().stream().map(Enum::name).toList());v.put("lock",p.lock());v.put("busyUntil",p.busyUntil());v.put("drainUntil",p.drainUntil());
        v.put("rejections",p.rejections());v.put("startedAt",p.startedAt());v.put("deadline",p.deadline());v.put("outcome",p.outcome().name());v.put("failReason",p.failReason());
        v.put("finishedAt",p.finishedAt());v.put("lastSeq",p.lastSeq());v.put("puzzleId",s.id()+"@"+p.startedAt());
        var e=p.lastEvent();if(e!=null)v.put("event",Map.of("seq",e.seq(),"type",e.type(),"reagent",e.reagent()==null?"":e.reagent().name(),"reason",e.reason()));
        return v; // the recipe is deliberately absent: it is derived from the sample with THE ALCHEMIST'S JOURNAL
    }
    private void tickFormula(Room room){
        for(var e:room.formula.entrySet()){
            var p=e.getValue();boolean wasDraining=p.draining();boolean changed=p.advance(now());
            Member m=room.members.values().stream().filter(x->x.id.equals(e.getKey())).findFirst().orElse(null);if(m==null)continue;
            formulaOutcome(room,m,p);
            if((changed||wasDraining&&!p.draining()||p.outcome()==com.erni.finalanswer.gameplay.elevator.FormulaPuzzle.Outcome.RUNNING&&now()-p.sentAt>=1000)&&m.peer!=null){p.sentAt=now();m.peer.send(Protocol.event("FORMULA_UPDATED","",snapshot(room,m,false)));}
        }
    }
    private void tickPressure(Room room){
        for(var e:room.pressure.entrySet()){
            var puzzle=e.getValue();boolean changed=puzzle.advance(now());Member m=room.members.values().stream().filter(x->x.id.equals(e.getKey())).findFirst().orElse(null);if(m==null)continue;
            pressureOutcome(room,m,puzzle);
            // outcome changes go out at once; running puzzles get a light 1 s authoritative resync
            boolean running=puzzle.outcome()==com.erni.finalanswer.gameplay.elevator.PressurePuzzle.Outcome.RUNNING,resync=running&&(now()-puzzle.sentAt>=1000||puzzle.surgeWarning()&&now()-puzzle.sentAt>=250||puzzle.diagnosing()&&now()-puzzle.sentAt>=250);
            // discrete events (code revealed, surge fired) go out on the tick they happen
            long ready=puzzle.diagnosticReadyAt(),surge=puzzle.surged()?puzzle.startedAt()+puzzle.config().surgeAt():-1;
            if(running&&(ready>0&&now()>=ready&&puzzle.sentAt<ready||surge>0&&puzzle.sentAt<surge||puzzle.lastNoiseAt()>0&&puzzle.sentAt<puzzle.lastNoiseAt()))resync=true;
            if((changed||resync)&&m.peer!=null){puzzle.sentAt=now();m.peer.send(Protocol.event("PRESSURE_UPDATED","",snapshot(room,m,false)));}
        }
    }
    /** Every finished mode is scored exactly once: points by place, then a summary for the host's screen and the phones. */
    private void scoreFinishedModes(Room room){
        var rs=room.raceSession;
        if(rs!=null&&rs.ended&&first(room,"race",rs)){Map<String,Integer> pts=new HashMap<>();
            for(var p:rs.players.values())pts.put(p.id,p.status.equals("SAVED")&&p.place>0?ModeScoring.place(p.place):p.alive?ModeScoring.REST:ModeScoring.OUT);
            award(room,pts);publishSummary(room,pts,"race");}
        var sh=room.shift;
        if(sh!=null&&sh.phase()==com.erni.finalanswer.gameplay.elevator.CageShift.Phase.END&&first(room,"cage",sh)){Map<String,Integer> pts=new HashMap<>();
            for(var c:sh.cages.values())pts.put(c.id,c.dead||c.blown?ModeScoring.NONE:c.outcome==com.erni.finalanswer.gameplay.elevator.CageShift.Outcome.OK?ModeScoring.CAGE_CLEAR:ModeScoring.CAGE_HELD);
            award(room,pts);publishSummary(room,pts,"cage");}
        var cb=room.cursed;
        if(cb!=null&&cb.finished()&&first(room,"boxes",cb)){Map<String,Integer> pts=new HashMap<>();var out=cb.eliminatedPlayers();
            for(String id:cb.playerIds())pts.put(id,!cb.hiders().contains(id)?ModeScoring.REST:out.contains(id)?ModeScoring.OUT:ModeScoring.SURVIVED);
            award(room,pts);publishSummary(room,pts,"boxes");}
        var cards=room.cards;
        if(cards!=null&&cards.phase()==CursedCardsSession.Phase.FINISHED&&first(room,"cards",cards)){Map<String,Integer> pts=new HashMap<>();String loser=cards.loserId();
            for(String id:cards.seats)pts.put(id,id.equals(loser)?ModeScoring.NONE:ModeScoring.SAFE_CARDS);
            award(room,pts);publishSummary(room,pts,"cards");}
        var fs=room.finalSecond;
        if(fs!=null&&fs.phase()==FinalSecondSession.Phase.RESULTS&&first(room,"final-second",fs)){Map<String,Integer> pts=new HashMap<>();
            for(var r:fs.results())pts.put(r.playerId(),r.eliminated()?ModeScoring.OUT:ModeScoring.place(r.rank()));
            award(room,pts);publishSummary(room,pts,"final-second");}
        var rm=room.rareMinds;
        if(rm!=null&&!rm.standings().isEmpty()&&first(room,"rare-minds",rm))payRareMinds(room,rm);
        var tod=room.thinkOrDie;
        if(tod!=null&&!tod.standings().isEmpty()&&first(room,"think-or-die",tod))payThinkOrDie(room,tod);
        var imp=room.impostor;var ir=imp==null?null:imp.result();
        if(ir!=null&&first(room,"impostor",ir)){Map<String,Integer> pts=new HashMap<>();
            for(var p:ir.participants())pts.put(p.playerId(),p.winner()?ModeScoring.WIN_SIDE:ModeScoring.LOSE_SIDE);
            award(room,pts);publishSummary(room,pts,"impostor");}
        // these modes add their own points; only the summary is new
        if(room.game!=null&&room.game.phase==Phase.GAME_FINISHED&&first(room,"questions",room.game)){publishSummary(room,new HashMap<>(room.quizEarned),"questions");room.quizEarned.clear();}
        if(room.breach!=null&&room.breachScored&&first(room,"breach",room.breach)){Map<String,Integer> pts=new HashMap<>();if(room.lastBreachResult!=null)for(var row:room.lastBreachResult.rankings())pts.put(row.playerId(),(int)Math.min(Integer.MAX_VALUE,row.accessPoints()));publishSummary(room,pts,"breach");}
        if(room.forgotten!=null&&room.forgotten.scored()&&first(room,"forgotten",room.forgotten)){Map<String,Integer> pts=new HashMap<>();for(var e:room.forgotten.results().entrySet())pts.put(e.getKey(),e.getValue().points());publishSummary(room,pts,"forgotten");}
    }
    private static boolean first(Room room,String mode,Object session){return room.scoredModes.add(mode+":"+System.identityHashCode(session));}
    private static void award(Room room,Map<String,Integer> pts){for(Member m:room.members.values()){Integer p=pts.get(m.id);if(p!=null&&!m.host)m.score=(int)Math.min(Integer.MAX_VALUE,(long)m.score+p);}}
    private void publishSummary(Room room,Map<String,Integer> earned,String mode){
        List<Map<String,Object>> rows=new ArrayList<>();
        for(Member m:room.members.values()){if(m.host||m.left)continue;Map<String,Object> r=new LinkedHashMap<>();
            r.put("playerId",m.id);r.put("name",m.name);r.put("characterId",m.characterId);r.put("earned",earned.getOrDefault(m.id,0));r.put("total",m.score);rows.add(r);}
        rows.sort((a,b)->a.get("earned").equals(b.get("earned"))?Integer.compare((int)b.get("total"),(int)a.get("total")):Integer.compare((int)b.get("earned"),(int)a.get("earned")));
        Map<String,Object> v=new LinkedHashMap<>();v.put("id",UUID.randomUUID().toString());v.put("mode",mode);v.put("at",now());v.put("rows",rows);
        room.modeSummary=v;System.out.println("[score] "+mode+" room="+room.code+" rows="+rows.size());broadcast(room,"MODE_SUMMARY");
    }
    private static final long RACE_AUTO_END_MS=18_000;
    private void tickRoom(Room room) {
        if(room.croc!=null&&room.croc.tick(now()))crocodileMoved(room);
        if(room.breach!=null&&tickBreach(room))broadcast(room,"SYSTEM_BREACH_STATE");
        // nobody is ever stuck on a finished SYSTEM BREACH: if the host never ends it, the room returns to the lobby
        if(room.breach!=null&&room.breach.phase()==SystemBreachPhase.FINISHED){if(room.breachFinishedAt==0)room.breachFinishedAt=now();else if(now()-room.breachFinishedAt>=BREACH_AUTO_END_MS)endBreach(room);}
        if(room.rareMinds!=null)tickRareMinds(room);
        if(room.thinkOrDie!=null)tickThinkOrDie(room);
        if(room.challenge!=null)tickChallenge(room);
        applyRevivals(room);
        scoreFinishedModes(room);
        if(room.raceSession!=null&&!room.raceSession.ended){Set<String> on=room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).collect(java.util.stream.Collectors.toSet());
            if(room.raceSession.tick(now(),on)){finishRaceIfEnded(room);raceRelay(room,true);}}
        // like every other mode: once the results ceremony has played, the race closes itself and every phone returns to the lobby
        if(room.webGame.equals("race")&&room.raceEndedAt>0&&now()-room.raceEndedAt>=RACE_AUTO_END_MS){room.raceEndedAt=0;room.webGame="";room.webGameId="";room.race.clear();room.raceSession=null;room.lobbyId=UUID.randomUUID().toString();broadcast(room,"WEB_GAME_CLOSED");}
        tickPressure(room); tickFormula(room); tickBomb(room); if(room.shift!=null&&room.webGame.equals("broken-elevator")&&room.shift.advance(now()))broadcast(room,"CAGE_UPDATE");
        if(room.cursed!=null&&room.cursed.tick(now(),room.members.values().stream().filter(m->m.left).map(m->m.id).collect(java.util.stream.Collectors.toSet())))broadcast(room,"CURSED_BOXES_UPDATED");
        if(room.impostor!=null) {
            var mini=room.impostor;
            if(mini.gameplay()) {
                Set<String> connected=new LinkedHashSet<>();
                room.members.values().stream().filter(m->m.peer!=null&&!m.left).forEach(m->connected.add(m.id));
                if(mini.advance(now(),connected)){
                    if(mini.result()!=null){room.lastImpostorResult=mini.result();broadcast(room,"IMPOSTOR_COMPLETED");}
                    else broadcast(room,mini.phase()==com.erni.finalanswer.gameplay.impostor.ImpostorPhase.ROUND_CLUE_REVEAL?
                        "IMPOSTOR_CLUES_REVEALED":"IMPOSTOR_UPDATED");
                }
            } else if(mini.tick(now()))broadcast(room,"SUSPICION_FINALIZED");
        }
        GameSession game=room.game; if(room.cursed!=null || room.challenge!=null || game==null || game.phase==Phase.GAME_FINISHED) return;
        if(game.phase==Phase.STARTING && game.intro!=null&&game.intro.reportDeadline(now())){
            // Report a stalled/late presentation, but never cut speech or open answers automatically.
            broadcast(room,"INTRO_TIMING_WARNING");
        }
        if(game.phase==Phase.STARTING && game.intro==null&&now()>=game.phaseStartedAt+Protocol.LOBBY_TRANSITION_MILLIS){
            // The start roster is frozen. Reconnecting members retain their original seat.
            if(startOnlyChallenge(room))broadcast(room,"THINK_OR_DIE_STARTED");
            else{game.next(game.phaseStartedAt+Protocol.LOBBY_TRANSITION_MILLIS);broadcast(room,"QUESTION_STARTED");}
        }
        if(game.phase==Phase.ANSWERING && now()>=game.deadline) {
            game.endAnswers(game.deadline); broadcast(room,"ANSWERING_FINISHED");
        }
        long limit=switch(game.phase) {
            case QUESTION_PRESENTATION -> 90_000;
            case REVEALING, RESULTS -> 30_000;
            default -> Long.MAX_VALUE;
        };
        if(now()-game.phaseStartedAt>limit || room.host.peer==null && now()-room.host.seen>60_000) {
            game.finish("HOST_UNRESPONSIVE",now()); broadcast(room,"GAME_FINISHED");
        }
    }
    public synchronized void shutdown() { for(Room r:new ArrayList<>(rooms.values())) closeRoom(r,"SERVER_SHUTDOWN"); }
    private void closeRoom(Room room,String reason) {
        room.revision++;
        if(room.impostor!=null)room.impostor.close();
        if(room.breach!=null)room.breach.close();
        for(Member member:allMembers(room)) if(member.peer!=null) {
            member.peer.send(Protocol.event("ROOM_CLOSED","",Map.of("reason",reason)));
            disconnectMember(member,reason);
        }
        rooms.remove(room.code);
    }
    private void disconnectMember(Member member,String reason) {
        for(Room room:rooms.values())if(room.lastCommand!=null)room.lastCommand.disconnect(member.id,now());
        if(member.peer!=null) { bindings.remove(member.peer.id()); member.peer.close(reason.equals("CONNECTION_LOST")?4000:4002,reason); member.peer=null; }
        member.seen=now();
    }
    /** RACE: each phone simulates its own runner and reports ~5 Hz; the server relays everyone's state (no full snapshot). */
    private void raceState(Room room,Member member,JsonObject data){
        if(!room.webGame.equals("race")||member.host)return;
        double[] v=new double[10];
        try{var a=data.getAsJsonArray("s");if(a==null||a.size()!=10)throw new IllegalArgumentException();for(int i=0;i<10;i++){double d=a.get(i).getAsDouble();if(!Double.isFinite(d)||Math.abs(d)>100_000)throw new IllegalArgumentException();v[i]=d;}}
        catch(RuntimeException bad){throw new Failure(400,"INVALID_RACE_STATE");}
        long t=now();
        if(room.raceMap==5){
            if(room.raceSession==null||room.raceSession.ended||t<room.raceStart)return;
            // Match the fastest uninterrupted dive, allowing for clock jitter.
            double seconds=(t-room.raceStart)/1000.0+.15;
            double ramp=Math.min(seconds,34.0/15);
            double maxDepth=7.5*ramp*ramp+34*(seconds-ramp);
            if(Math.abs(v[0])>6||Math.abs(v[1])>6||v[2]<0||v[2]>208||v[5]<0||v[5]>2
                ||v[2]>maxDepth+1||v[5]*64>v[2]||v[7]>0&&(v[2]<208||v[5]!=2))return;
        }
        room.race.put(member.id,v);boolean changed=false;
        var rs=room.raceSession;
        if(rs!=null){
            if(rs.checkpoints==null&&data.has("c")&&data.has("f")){try{var c=data.getAsJsonArray("c");double[] cps=new double[c.size()];for(int i=0;i<cps.length;i++)cps[i]=c.get(i).getAsDouble();rs.course(cps,data.get("f").getAsDouble());}catch(RuntimeException ignored){}}
            changed=rs.report(member.id,v,t);if(changed)finishRaceIfEnded(room);
        }
        raceRelay(room,changed);
    }
    private void finishRaceIfEnded(Room room){
        var rs=room.raceSession;if(rs==null||!rs.ended||room.raceScored)return;room.raceScored=true;room.raceEndedAt=now();
        for(Member m:room.members.values())if(rs.players.containsKey(m.id))m.alive=rs.survived(m.id);
        System.out.println("[race] end room="+room.code+" survivors="+room.members.values().stream().filter(m->m.alive).count());
        broadcast(room,"RACE_FINISHED");
    }
    private void raceRelay(Room room,boolean force){
        long t=now();if(!force&&t-room.raceRelayAt<90)return;room.raceRelayAt=t;
        Map<String,Object> payload=new LinkedHashMap<>();payload.put("serverTime",t);payload.put("id",room.webGameId);
        Map<String,Object> runners=new LinkedHashMap<>();for(var e:room.race.entrySet())runners.put(e.getKey(),e.getValue());payload.put("runners",runners);
        if(room.raceSession!=null)payload.put("run",room.raceSession.snapshot(t));
        for(Member m:allMembers(room))if(m.peer!=null)m.peer.send(Protocol.event("RACE_POS","",payload));
    }
    private void broadcast(Room room,String type) {
        room.revision++;
        for(Member member:allMembers(room)) if(member.peer!=null)
            member.peer.send(Protocol.event(type,"",snapshot(room,member,false)));
    }
    private List<Member> allMembers(Room room) {
        var members=new ArrayList<>(room.members.values()); members.add(room.host); return members;
    }
    private Map<String,Object> snapshot(Room room,Member self,boolean credentials) {
        GameSession game=room.game; Phase phase=game==null?Phase.LOBBY:game.phase;
        Map<String,Object> value=new LinkedHashMap<>();
        value.put("protocolVersion",Protocol.VERSION); value.put("roomId",room.id); value.put("code",room.code); value.put("roomCode",room.code);
        value.put("name",room.name); value.put("maxPlayers",room.maxPlayers); value.put("gameMode",room.mode); value.put("questionCount",room.questionCount);
        value.put("roomSettings",Map.of("name",room.name,"maxPlayers",room.maxPlayers,"gameMode",room.mode,"questionCount",room.questionCount,"passwordRequired",room.passwordHash!=null));
        value.put("roomStatus",(room.lastCommand!=null||room.cards!=null||room.forgotten!=null||room.finalSecond!=null||room.rareMinds!=null||room.thinkOrDie!=null||room.breach!=null)?"IN_GAME":room.cursed!=null?room.cursed.finished()?"GAME_FINISHED":"IN_GAME":game==null?"LOBBY":phase==Phase.GAME_FINISHED?"GAME_FINISHED":"IN_GAME");
        value.put("phase",phase.name()); value.put("revision",room.revision); value.put("serverTime",now()); value.put("publicUrl",publicUrl);
        value.put("hostConnected",room.host.peer!=null);
        value.put("availableCharacters",CHARACTERS.stream().filter(c->room.members.values().stream().noneMatch(m->m.characterId.equals(c))).toList());
        value.put("canStart",game==null && room.impostor==null && room.cursed==null && room.lastCommand==null&&room.cards==null&&room.forgotten==null&&room.finalSecond==null&&room.rareMinds==null&&room.thinkOrDie==null&&room.breach==null && room.host.peer!=null && !room.members.isEmpty() && room.members.values().stream().allMatch(m->m.peer!=null&&!m.left));
        value.put("impostorSettings",room.impostorSettings);value.put("impostorWordCategories",List.of("DEFAULT"));
        if(room.modeSummary!=null)value.put("modeSummary",room.modeSummary);value.put("lobbyId",room.lobbyId); value.put("language",room.language); value.put("elevatorDifficulty",room.difficulty.name());
        if(room.croc!=null)value.put("croc",room.croc.view());
        if(!room.webGameId.isEmpty()){value.put("webGame",room.webGame);value.put("webGameId",room.webGameId);
            if(room.webGame.equals("race")){value.put("race",Map.of("map",room.raceMap,"seed",room.raceSeed,"startAt",room.raceStart,"id",room.webGameId));if(room.raceSession!=null)value.put("run",room.raceSession.snapshot(now()));}}
        if(self!=null&&!self.host){var pz=room.pressure.get(self.id);if(pz!=null)value.put("elevatorPressure",pressureView(pz));var fz=room.formula.get(self.id);if(fz!=null)value.put("elevatorFormula",formulaView(fz));var bz=room.bomb.get(self.id);if(bz!=null)value.put("elevatorBomb",bombView(bz));value.put("elevatorRepairs",self.elevatorRepairs);if(room.shift!=null){room.shift.add(self.id);var cv=cageShiftView(room);cv.put("me",cageCell(room.shift.cages.get(self.id)));value.put("cage",cv);}value.put("elevatorPenalties",self.elevatorPenalties);}
        if(room.impostor==null && !room.impostorRoster.isEmpty())value.put("impostorLobby",Map.of("sessionId",room.lobbyId,"participantIds",room.impostorRoster));
        List<Map<String,Object>> players=new ArrayList<>();
        for(Member member:room.members.values()) {
            Map<String,Object> p=new LinkedHashMap<>();
            p.put("id",member.id); p.put("name",member.name); p.put("nickname",member.name); p.put("host",false);
            p.put("characterId",member.characterId); p.put("connectionStatus",member.peer==null?"OFFLINE":"ONLINE");
            boolean ghost=!member.alive||room.cursed!=null&&room.cursed.isGhost(member.id);
            p.put("isAlive",!ghost);p.put("isGhost",ghost);p.put("lifeState",ghost?"GHOST":"ALIVE");p.put("canReturn",ghost&&!member.left);p.put("score",member.score);p.put("souls",room.souls.balance(member.id));p.put("revivalPending",member.revivalPending);
            p.put("hasSubmittedAnswer",game!=null&&game.submitted.containsKey(member.id)); players.add(p);
        }
        value.put("players",players); value.put("currentPlayers",players);
        // The host races in THE LAST COMMAND but is not a lobby member; race boards need its public name.
        if(room.lastCommand!=null)value.put("lastCommandHost",Map.of("id",room.host.id,"nickname",room.host.name));
        if(self!=null) {
            value.put("host",self.host); value.put("selfId",self.id);
            value.put("hasSubmittedAnswer",game!=null&&game.submitted.containsKey(self.id));
            value.put("currentAnswer",game==null?-1:game.submitted.getOrDefault(self.id,-1));
            if(credentials) { value.put("token",self.token); if(self.host) value.put("hostSession",self.token); else value.put("sessionToken",self.token); }
        }
        if(room.lastCommand!=null)value.put("lastCommand",room.lastCommand.snapshot(self==null?"":self.id,now()));
        if(room.cards!=null)value.put("cursedCards",room.cards.snapshot(self==null?"":self.id,self!=null&&self.host,now()));
        if(tod(room)!=null)value.put("thinkOrDie",tod(room).snapshot(self==null||self.host?null:self.id,self!=null&&self.host,now()));
        if(room.rareMinds!=null)value.put("rareMinds",room.rareMinds.snapshot(self==null||self.host?null:self.id,self!=null&&self.host,now()));
        if(room.finalSecond!=null)value.put("finalSecond",room.finalSecond.snapshot(self==null?"":self.id,self!=null&&self.host,now()));
        if(room.breach!=null)value.put("systemBreach",room.breach.snapshot(self==null?"":self.id,self!=null&&self.host,now(),breachOnline(room),breachNames(room)));
        if(room.forgotten!=null)value.put("forgottenRoom",room.forgotten.snapshot(self==null?"":self.id,self!=null&&self.host,now()));
        if(room.cursed!=null){
            Set<String> online=room.members.values().stream().filter(m->m.peer!=null&&!m.left).map(m->m.id).collect(java.util.stream.Collectors.toSet());
            value.put("cursedBoxes",room.cursed.snapshot(self==null?"":self.id,self!=null&&self.host,room.host.peer!=null,online,now()));
        }
        if(room.impostor!=null) {
            var session=room.impostor;var suspicion=session.current();
            Map<String,Object> mini=new LinkedHashMap<>();
            mini.put("sessionId",session.id);
            mini.put("phase",suspicion==null?"READY":suspicion.finalized()?"SUSPICION_FINALIZED":"PRELIMINARY_SUSPICION");
            mini.put("round",suspicion==null?0:suspicion.round);
            mini.put("deadline",suspicion==null?0:suspicion.deadline);
            mini.put("eligibleCount",suspicion==null?0:suspicion.eligibleCount());
            mini.put("submittedCount",suspicion==null?0:suspicion.submittedCount());
            List<Map<String,Object>> suspects=new ArrayList<>();
            for(Member player:room.members.values())if(session.participants().contains(player.id))
                suspects.add(Map.of("id",player.id,"name",player.name,"characterId",player.characterId));
            mini.put("participants",suspects);
            if(self!=null) {
                mini.put("eligible",suspicion!=null && suspicion.eligible(self.id));
                String selection=suspicion==null?null:suspicion.ownSelection(self.id);
                mini.put("hasSubmitted",selection!=null);
                if(selection!=null)mini.put("selectedSuspectId",selection);
            }
            if(session.gameplay()) {
                boolean suspecting=session.phase()==com.erni.finalanswer.gameplay.impostor.ImpostorPhase.PRELIMINARY_SUSPICION;
                mini.put("phase",session.phase().name());mini.put("round",session.clueRound());if(self!=null&&self.host)mini.put("writingUntil",session.writingUntil(now()));
                if(session.phase()==com.erni.finalanswer.gameplay.impostor.ImpostorPhase.ROLE_REVEAL)mini.put("roleRevealDurationMillis",ImpostorSession.ROLE_MILLIS);
                mini.put("deadline",session.deadline());mini.put("suspicionFinalized",suspecting && suspicion.finalized());
                if(self!=null&&self.host&&session.phase()==com.erni.finalanswer.gameplay.impostor.ImpostorPhase.ROUND_CLUE_INPUT)mini.put("clueReadyIds",session.participants().stream().filter(session::clueSubmitted).toList());
                mini.put("revealSequence",session.revealSequence());mini.put("revealedClues",session.revealedClues());
                if(!suspecting){mini.put("submittedCount",session.clueCount());mini.put("eligibleCount",session.participants().size());
                    mini.remove("selectedSuspectId");mini.put("hasSubmitted",false);mini.put("eligible",false);}
                if(self!=null) {
                    mini.putAll(session.privateRole(self.id));
                    mini.put("activeParticipant",session.participants().contains(self.id));
                    mini.put("clueSubmitted",session.clueSubmitted(self.id));
                    if(session.ownClue(self.id)!=null)mini.put("ownClue",session.ownClue(self.id));
                }
            }
            if(session.finalStage()) {
                mini.put("finalPhaseStartedAt",session.finalPhaseStartedAt());
                mini.put("finalRevealStartedAt",session.finalRevealStartedAt());
                if(session.identityRevealStartedAt()>0)mini.put("identityRevealStartedAt",session.identityRevealStartedAt());
                var voting=session.finalVoting();
                mini.put("finalEligibleCount",session.participants().size());
                mini.put("finalSubmittedCount",voting==null?0:voting.submitted());
                if(self!=null && voting!=null) {
                    String own=voting.ownVote(self.id);mini.put("finalVoteSubmitted",own!=null);
                    if(own!=null)mini.put("ownFinalVote",own);
                }
                if(session.votesPublic()) {
                    var result=voting.snapshot();
                    mini.put("finalVoteSnapshot",Map.of("sequenceId",session.id+":final:1","counts",result.counts(),"stampTargets",result.stampTargets()));
                    if(session.phase()!=com.erni.finalanswer.gameplay.impostor.ImpostorPhase.FINAL_VOTE_REVEAL)mini.put("leadingSuspects",result.leaders());
                }
                if(session.identityPublic()) {
                    mini.put("revealedImpostorId",session.revealedImpostor());
                    mini.put("outcome",voting.snapshot().outcome().name());
                }
            }
            if(session.result()!=null){mini.put("result",session.result());mini.put("completed",true);mini.put("continuation","UNASSIGNED");}
            value.put("impostor",mini);
            value.put("roomStatus","IN_GAME");
        }
        if(game!=null) {
            if(game.intro!=null&&game.phase==Phase.STARTING)value.put("intro",game.intro.snapshot(now()));
            value.put("transitionStartedAt",game.phase==Phase.STARTING?game.phaseStartedAt:0);
            value.put("transitionEndsAt",game.phase==Phase.STARTING?game.phaseStartedAt+Protocol.LOBBY_TRANSITION_MILLIS:0);
            value.put("roundTitle","РАУНД 1 — ПЕРВЫЙ ВОПРОС");
            value.put("participantIds",game.participants);
            value.put("gameId",game.id); value.put("questionNumber",game.index+1); value.put("questionCount",game.questions.size());
            value.put("questionStartTime",game.questionStartedAt); value.put("phaseStartedAt",game.phaseStartedAt); value.put("answeringStartedAt",game.answeringStartedAt);
            value.put("deadline",game.deadline); value.put("answeringEndedAt",game.endedAt);
            value.put("remainingMilliseconds",phase==Phase.ANSWERING?Math.max(0,game.deadline-now()):0);
            value.put("finishReason",game.finishReason);
            if(game.question()!=null) {
                var q=game.question(); Map<String,Object> question=new LinkedHashMap<>();
                question.put("id",q.id()); question.put("text",q.text()); question.put("answers",q.answers());
                // Host gets the key only AFTER deadline, to prepare its existing closing/reveal animation.
                if(phase==Phase.RESULTS || phase==Phase.GAME_FINISHED || phase==Phase.REVEALING&&self!=null&&self.host)
                    question.put("correctAnswerIndex",q.correctAnswerIndex());
                value.put("question",question);
                if(phase==Phase.RESULTS || phase==Phase.GAME_FINISHED) value.put("results",game.results());
            }
        }
        return value;
    }
    private Room find(String code) {
        Room room=rooms.get(code.toUpperCase(Locale.ROOT));
        if(room==null) throw new Failure(404,"ROOM_NOT_FOUND"); return room;
    }
    private Member authenticate(Room room,String token) {
        Member m=same(room.host.token,token)?room.host:room.members.get(token);
        if(m==null||m.left) throw new Failure(403,"SESSION_ENDED"); return m;
    }
    private static void requireHost(Member m) { if(!m.host) throw new Failure(403,"HOST_ONLY"); }
    private long now() { return time.getAsLong(); }
    private String code() { String code; do { StringBuilder b=new StringBuilder(); for(int i=0;i<6;i++) b.append(ALPHABET.charAt(random.nextInt(ALPHABET.length()))); code=b.toString(); } while(rooms.containsKey(code)); return code; }
    private String token() { byte[] bytes=new byte[32]; random.nextBytes(bytes); return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes); }
    private static int integer(String raw,int min,int max,String error) { try { int n=Integer.parseInt(raw); if(n>=min&&n<=max)return n; } catch(NumberFormatException ignored){} throw new Failure(400,error); }
    /** Constant time token check: the comparison never leaks how many leading characters matched. */
    private static boolean same(String a,String b){return a!=null&&b!=null&&MessageDigest.isEqual(a.getBytes(java.nio.charset.StandardCharsets.UTF_8),b.getBytes(java.nio.charset.StandardCharsets.UTF_8));}
    private static String text(String value,int max,String error) {
        String s=value==null?"":value.strip();
        if(s.isBlank()||s.codePointCount(0,s.length())>max||s.codePoints().anyMatch(c->Character.isISOControl(c)||Character.getType(c)==Character.FORMAT)) throw new Failure(400,error);
        return s;
    }
    private static byte[] hash(String password,byte[] salt) {
        PBEKeySpec spec=new PBEKeySpec(password.toCharArray(),salt,100_000,256);
        try { return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded(); }
        catch(GeneralSecurityException e) { throw new IllegalStateException(e); } finally {spec.clearPassword();}
    }
    public static String quote(String text) { return Protocol.JSON.toJson(text); }
    private static String json(Object value) {return Protocol.JSON.toJson(value);}
    private record Binding(Room room,Member member) {}
    private static final class Room {
        final String id=UUID.randomUUID().toString(), name,mode; String code; final long createdAt=System.nanoTime();
        /** SOULS balances for this room's session. */
        final com.finalanswer.server.economy.SoulsWallet souls=new com.finalanswer.server.economy.SoulsWallet();
        final int maxPlayers,questionCount; final byte[] salt,passwordHash;
        final Set<String> scoredModes=new HashSet<>(); final Map<String,Integer> quizEarned=new HashMap<>(); Map<String,Object> modeSummary;
        int raceMap=1; long raceSeed,raceStart,raceRelayAt,raceEndedAt; RaceSession raceSession; boolean raceScored; final Map<String,double[]> race=new LinkedHashMap<>();
        CrocodileMatch croc;
        String webGame="",webGameId="",language="en"; long webGameAt; com.erni.finalanswer.gameplay.elevator.CageShift shift; final com.erni.finalanswer.gameplay.elevator.CageShift.BombBag bombBag=new com.erni.finalanswer.gameplay.elevator.CageShift.BombBag(); com.erni.finalanswer.gameplay.elevator.Difficulty difficulty=com.erni.finalanswer.gameplay.elevator.Difficulty.NORMAL;
        final Map<String,com.erni.finalanswer.gameplay.elevator.PressurePuzzle> pressure=new LinkedHashMap<>();
        final Map<String,com.erni.finalanswer.gameplay.elevator.FormulaPuzzle> formula=new LinkedHashMap<>();
        final Map<String,com.erni.finalanswer.gameplay.elevator.BombPuzzle> bomb=new LinkedHashMap<>();
        String lobbyId=UUID.randomUUID().toString();List<String> impostorRoster=List.of();
        com.erni.finalanswer.gameplay.impostor.ImpostorSettings impostorSettings=com.erni.finalanswer.gameplay.impostor.ImpostorSettings.defaults();
        com.erni.finalanswer.gameplay.impostor.ImpostorMatchResult lastImpostorResult;
        final Map<String,Member> members=new LinkedHashMap<>(); Member host; GameSession game; ImpostorSession impostor; CursedBoxesSession cursed; LastCommandSession lastCommand; CursedCardsSession cards; ForgottenRoomSession forgotten; FinalSecondSession finalSecond; com.finalanswer.server.game.rareminds.RareMindsSession rareMinds; long rareMindsDoneAt,rareLiveAt; com.finalanswer.server.game.thinkordie.ThinkOrDieSession thinkOrDie; long thinkOrDieDoneAt,thinkOrDieLiveAt; /** THINK OR DIE as one challenge inside the main match */ com.finalanswer.server.game.thinkordie.ThinkOrDieSession challenge; SystemBreachSession breach; SystemBreachView.Outcome lastBreachResult; boolean breachScored; long breachFinishedAt; final Map<String,Integer> breachKeysBought=new HashMap<>(); long breachEventSequence; String breachStartRequest=""; final FinalSecondSession.TaskBag fsTasks=new FinalSecondSession.TaskBag(); long revision;
        Room(String code,String name,int max,String mode,int questions,byte[] salt,byte[] hash) {
            this.code=code;this.name=name;maxPlayers=max;this.mode=mode;questionCount=questions;this.salt=salt;passwordHash=hash;
        }
    }
    private static final class Member {
        final String id=UUID.randomUUID().toString(),name,token; final boolean host;
        String characterId="host"; boolean alive=true,left,everConnected,revivalPending; int score,elevatorRepairs,elevatorPenalties,cageTask; String cageKind=""; long cageFailAt; long seen; Peer peer;
        Member(String name,boolean host,String token,long now){this.name=name;this.host=host;this.token=token;seen=now;}
    }
    public static final class Failure extends RuntimeException {
        public final int status;
        public Failure(int status,String code){super(code);this.status=status;}
    }
}
