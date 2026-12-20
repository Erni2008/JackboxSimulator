package com.erni.finalanswer;

import com.badlogic.gdx.Game;
import com.badlogic.gdx.Gdx;
import com.badlogic.gdx.Input;
import com.erni.finalanswer.localization.Localization;
import com.erni.finalanswer.network.RoomApiClient;
import com.erni.finalanswer.rooms.RoomConfiguration;
import com.erni.finalanswer.rooms.RoomSession;
import com.erni.finalanswer.screens.GenerationCodeScreen;
import com.erni.finalanswer.screens.MainMenu;
import com.erni.finalanswer.screens.PlayScreen;
import com.erni.finalanswer.screens.RoomSettingsScreen;
import com.erni.finalanswer.screens.SettingsScreen;
import com.erni.finalanswer.settings.GameSettings;
import com.erni.finalanswer.settings.SettingsStore;
import com.erni.finalanswer.utils.DisplayManager;

/** Owns cached screens, persisted preferences and the live room session. */
public class FinalAnswerGame extends Game {
    private DisplayManager displayManager;
    private SettingsScreen settingsScreen;
    private SettingsStore settingsStore;
    private GameSettings settings;
    private Localization texts;

    public void setSceneFps(Integer fps){if(displayManager!=null)displayManager.setSceneFps(fps);}

    public GameSettings getSettings() {
        return settings;
    }

    private com.erni.finalanswer.webview.GameWebView webView=com.erni.finalanswer.webview.GameWebView.BROWSER;
    /** Where the web-based 3D mini-games are shown (in-game view on desktop, browser elsewhere). */
    public com.erni.finalanswer.webview.GameWebView getWebView(){return webView;}
    public void setWebView(com.erni.finalanswer.webview.GameWebView view){webView=view==null?com.erni.finalanswer.webview.GameWebView.BROWSER:view;}
    public Localization getTexts() {
        return texts;
    }

    public void showSettings() {
        if (settingsScreen == null) settingsScreen = new SettingsScreen(this);
        settingsScreen.beginEdit();
        setScreen(settingsScreen);
    }

    public void commitAudioVolumes(float master,float music,float sfx){commitAudioVolumes(master,music,sfx,com.erni.finalanswer.audio.AudioMix.GLOBAL.voice);}
    public void commitAudioVolumes(float master,float music,float sfx,float voice){
        var mix=com.erni.finalanswer.audio.AudioMix.GLOBAL;mix.voice=com.erni.finalanswer.audio.AudioMix.unit(voice);
        mix.master=com.erni.finalanswer.audio.AudioMix.unit(master);mix.music=com.erni.finalanswer.audio.AudioMix.unit(music);mix.sfx=com.erni.finalanswer.audio.AudioMix.unit(sfx);
        settingsStore.saveAudio(mix);
    }

    public boolean isChangingDisplay() {
        return displayManager.isChanging();
    }

    public void previewDisplay(GameSettings settings) {
        displayManager.apply(settings);
    }

    /** push the game language to the room (host only, when connected) */
    private void shareLanguage(){ if(activeRoom!=null&&activeRoom.host()&&realtime!=null&&realtime.connected()&&settings!=null) realtime.send("SET_LANGUAGE",java.util.Map.of("language",settings.language())); }

    public void commitSettings(GameSettings candidate) {
        displayManager.apply(candidate);
        settingsStore.save(candidate);
        settings = candidate;
        previewLanguage(candidate.language()); shareLanguage();
        refreshMotion();
    }

    public void previewLanguage(String language) {
        texts.setLanguage(language);
        if (mainMenu != null) mainMenu.setLanguage(language);
        if (roomSettings != null) roomSettings.setLanguage(language);
        if (generationCode != null) generationCode.setLanguage(language);
        if (settingsScreen != null) settingsScreen.refreshLanguage();
    }

    private void refreshMotion() {
        if (roomSettings != null) roomSettings.setReducedMotion(settings.reducedMotion());
        if (generationCode != null) generationCode.setReducedMotion(settings.reducedMotion());
    }

    private com.erni.finalanswer.cursedboxes.CursedBoxesScreen cursedBoxes;
    private com.erni.finalanswer.cursedboxes.CursedBoxesLoadingScreen cursedLoading;
    private String lastCommandSession="";
    public void startLastCommand(){
        if(activeRoom==null||realtime==null){showTheLastCommand();return;}
        var snapshot=realtime.snapshot();if(snapshot==null||!snapshot.has("lobbyId"))return;
        realtime.send("START_LAST_COMMAND",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",snapshot.get("lobbyId").getAsString(),"seed",Long.toString(System.currentTimeMillis())));
    }
    public void reloadLastCommand(){if(realtime!=null&&realtime.snapshot()!=null&&realtime.snapshot().has("lastCommand"))openLastCommand(realtime.snapshot(),true);}
    private void openLastCommand(com.google.gson.JsonObject state,boolean force){
        var mini=state.getAsJsonObject("lastCommand");String session=mini.get("sessionId").getAsString();
        if(!force&&session.equals(lastCommandSession)&&getScreen() instanceof com.erni.finalanswer.lastcommand.TheLastCommandScreen)return;
        lastCommandSession=session;com.erni.finalanswer.lastcommand.OrbitCameraController.State cameraState=null;
        if(getScreen() instanceof com.erni.finalanswer.lastcommand.TheLastCommandScreen old){cameraState=old.cameraState();setScreen(null);}
        var screen=new com.erni.finalanswer.lastcommand.TheLastCommandScreen(this,Long.parseLong(mini.get("seed").getAsString()));
        screen.connectNetwork(realtime,state);if(cameraState!=null)screen.restoreCamera(cameraState);setScreen(screen);
    }
    private com.erni.finalanswer.systembreach.host.SystemBreachHostScreen breachDebug;
    public void startSystemBreach(){
        if(activeRoom==null||!activeRoom.host()||realtime==null||realtime.snapshot()==null)return;
        realtime.send("SYSTEM_BREACH_START",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",realtime.snapshot().get("lobbyId").getAsString()));
    }
    private void openSystemBreach(com.google.gson.JsonObject root){
        if(breachDebug==null)breachDebug=new com.erni.finalanswer.systembreach.host.SystemBreachHostScreen(root,getRoomCharacters(),id->realtime.send("SYSTEM_BREACH_END",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",id)),"ru".equals(getSettings().language()));
        else breachDebug.apply(root);if(getScreen()!=breachDebug)setScreen(breachDebug);
    }
    private void releaseSystemBreach(){if(breachDebug==null)return;var old=breachDebug;breachDebug=null;if(getScreen()==old)showBalances();old.dispose();}
    private com.erni.finalanswer.finalsecond.FinalSecondScreen finalSecondScreen;
    /** Host: start THE FINAL SECOND for every connected, living player. */
    public void startFinalSecond(){
        if(activeRoom==null||realtime==null||!activeRoom.host())return;
        var snapshot=realtime.snapshot();if(snapshot==null||!snapshot.has("lobbyId"))return;
        String lobby=snapshot.get("lobbyId").getAsString();var back=getScreen();
        // the rules film plays on the host screen first (skippable); the round starts when it ends
        var film=new com.erni.finalanswer.finalsecond.FinalSecondRulesFilm();
        setScreen(new com.badlogic.gdx.ScreenAdapter(){boolean sent;
            @Override public void show(){com.badlogic.gdx.Gdx.input.setInputProcessor(null);}
            @Override public void resize(int w,int h){film.resize(w,h);}
            @Override public void render(float dt){film.render(dt);if(sent||!film.done())return;sent=true;
                com.badlogic.gdx.Gdx.app.postRunnable(()->{film.dispose();
                    if(activeRoom==null||realtime==null||!realtime.connected()){setScreen(back);return;}
                    realtime.send("START_FINAL_SECOND",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",lobby));});}});
    }
    private void openFinalSecond(com.google.gson.JsonObject state){
        String session=state.getAsJsonObject("finalSecond").get("sessionId").getAsString();
        if(finalSecondScreen!=null&&finalSecondScreen.session().equals(session)){finalSecondScreen.apply(state);if(getScreen()!=finalSecondScreen)setScreen(finalSecondScreen);return;}
        releaseFinalSecond(false);
        finalSecondScreen=new com.erni.finalanswer.finalsecond.FinalSecondScreen(state,realtime::serverNow,id->{
            if(realtime!=null&&realtime.connected())realtime.send("END_FINAL_SECOND",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",id));});
        setScreen(finalSecondScreen);
    }
    private void releaseFinalSecond(boolean toLobby){if(finalSecondScreen==null)return;var old=finalSecondScreen;finalSecondScreen=null;if(toLobby)showBalances();else if(getScreen()==old)setScreen(null);old.dispose();}
    private com.erni.finalanswer.thinkordie.ThinkOrDieScreen thinkOrDieScreen;
    /** Host: start THINK OR DIE for every connected player (alive and ghosts). */
    public void startThinkOrDie(){startThinkOrDie("FFA");}
    private com.erni.finalanswer.thinkordie.TodSetupScreen todSetup;
    /** Host: the THINK OR DIE setup screen (mode, lives, turn time); START sends the choice, BACK returns to the room lobby. */
    public void showThinkOrDieSetup(){
        if(activeRoom==null||realtime==null||!activeRoom.host()||!realtime.connected())return;
        if(todSetup!=null)todSetup.dispose();
        todSetup=new com.erni.finalanswer.thinkordie.TodSetupScreen(()->realtime==null?null:realtime.snapshot(),"ru".equals(getSettings().language()),new com.erni.finalanswer.thinkordie.TodSetupScreen.Listener(){
            @Override public void start(com.erni.finalanswer.thinkordie.TodSetupScreen.Choice c){startThinkOrDie(c);}
            @Override public void back(){var s=todSetup;todSetup=null;showRoomLobby();if(s!=null)Gdx.app.postRunnable(s::dispose);}});
        setScreen(todSetup);
    }
    private void startThinkOrDie(com.erni.finalanswer.thinkordie.TodSetupScreen.Choice c){
        if(activeRoom==null||realtime==null||!realtime.connected())return;var snapshot=realtime.snapshot();if(snapshot==null||!snapshot.has("lobbyId"))return;
        realtime.send("START_THINK_OR_DIE",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",snapshot.get("lobbyId").getAsString(),"format",c.format(),"lives",c.lives(),"turnSeconds",c.turnSeconds(),"speedUp",c.speedUp()));
    }
    /** @param format FFA (survival, everyone against everyone), DUEL (1 on 1 knockout) or TEAMS (2 on 2 knockout) */
    public void startThinkOrDie(String format){
        if(activeRoom==null||realtime==null||!activeRoom.host()||!realtime.connected())return;
        var snapshot=realtime.snapshot();if(snapshot==null||!snapshot.has("lobbyId"))return;
        realtime.send("START_THINK_OR_DIE",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",snapshot.get("lobbyId").getAsString(),"format",format));
    }
    private com.erni.finalanswer.thinkordie.TodSurvivalScreen survivalScreen;
    private void openThinkOrDie(com.google.gson.JsonObject state){
        String session=state.getAsJsonObject("thinkOrDie").get("sessionId").getAsString();
        if(com.erni.finalanswer.thinkordie.TodSurvivalScreen.isSurvival(state)){ // the standalone mode: survival
            if(survivalScreen!=null&&survivalScreen.session().equals(session)){survivalScreen.apply(state);if(getScreen()!=survivalScreen)setScreen(survivalScreen);return;}
            releaseThinkOrDie(false);
            if(todSetup!=null){var ts=todSetup;todSetup=null;Gdx.app.postRunnable(ts::dispose);}
            survivalScreen=new com.erni.finalanswer.thinkordie.TodSurvivalScreen(state,realtime::serverNow,id->{
                if(realtime!=null&&realtime.connected())realtime.send("END_THINK_OR_DIE",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",id));});
            setScreen(survivalScreen);return;}
        if(thinkOrDieScreen!=null&&thinkOrDieScreen.session().equals(session)){thinkOrDieScreen.apply(state);if(getScreen()!=thinkOrDieScreen)setScreen(thinkOrDieScreen);return;}
        releaseThinkOrDie(false);
        thinkOrDieScreen=new com.erni.finalanswer.thinkordie.ThinkOrDieScreen(state,realtime::serverNow,id->{
            if(realtime!=null&&realtime.connected())realtime.send("END_THINK_OR_DIE",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",id));});
        setScreen(thinkOrDieScreen);
    }
    private void releaseThinkOrDie(boolean toLobby){
        if(survivalScreen!=null){var old=survivalScreen;survivalScreen=null;if(toLobby)showBalances();else if(getScreen()==old)setScreen(null);old.dispose();return;}
        if(thinkOrDieScreen==null)return;var old=thinkOrDieScreen;thinkOrDieScreen=null;if(toLobby)showBalances();else if(getScreen()==old)setScreen(null);old.dispose();}
    private com.erni.finalanswer.rareminds.RareMindsScreen rareMindsScreen;
    /** Host: start RARE MINDS for every connected player (its rules play on the big screen while phones get ready). */
    public void startRareMinds(){
        if(activeRoom==null||realtime==null||!activeRoom.host()||!realtime.connected())return;
        var snapshot=realtime.snapshot();if(snapshot==null||!snapshot.has("lobbyId"))return;
        realtime.send("START_RARE_MINDS",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",snapshot.get("lobbyId").getAsString()));
    }
    private void openRareMinds(com.google.gson.JsonObject state){
        String session=state.getAsJsonObject("rareMinds").get("sessionId").getAsString();
        if(rareMindsScreen!=null&&rareMindsScreen.session().equals(session)){rareMindsScreen.apply(state);if(getScreen()!=rareMindsScreen)setScreen(rareMindsScreen);return;}
        releaseRareMinds(false);
        rareMindsScreen=new com.erni.finalanswer.rareminds.RareMindsScreen(state,realtime::serverNow,id->{
            if(realtime!=null&&realtime.connected())realtime.send("END_RARE_MINDS",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",id));},this::openRareMindsMonitor);
        setScreen(rareMindsScreen);
    }
    private void releaseRareMinds(boolean toLobby){if(rareMindsScreen==null)return;var old=rareMindsScreen;rareMindsScreen=null;if(toLobby)showBalances();else if(getScreen()==old)setScreen(null);old.dispose();}
    /**
     * The host's private live-answer monitor opens in this computer's browser (a second monitor, a laptop the guests
     * cannot see). The host token travels in the URL fragment, which browsers never send to a server; the link is also
     * copied to the clipboard so the host can open it on their own phone.
     */
    private void openRareMindsMonitor(){
        if(activeRoom==null||!activeRoom.host())return;
        String url=hosting.apiUrl().replaceAll("/+$","")+"/rare-minds-monitor/?lang="+getTexts().getLanguage()+"#room="+activeRoom.code()+"&token="+activeRoom.token();
        try{Gdx.app.getClipboard().setContents(url);}catch(RuntimeException ignored){}
        if(!Gdx.net.openURI(url))Gdx.app.log("RareMinds","could not open the monitor in a browser; the link is on the clipboard");
    }
    private com.erni.finalanswer.forgottenroom.ForgottenRoomScreen forgottenScreen;
    /** Host: start THE FORGOTTEN ROOM (EASY / MEDIUM / HARD) for every connected player; score-only. */
    public void startForgottenRoom(String difficulty){
        if(activeRoom==null||realtime==null||!activeRoom.host())return;
        var snapshot=realtime.snapshot();if(snapshot==null||!snapshot.has("lobbyId"))return;
        realtime.send("START_FORGOTTEN_ROOM",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",snapshot.get("lobbyId").getAsString(),"difficulty",difficulty));
    }
    private void openForgottenRoom(com.google.gson.JsonObject state){
        String session=state.getAsJsonObject("forgottenRoom").get("sessionId").getAsString();
        if(forgottenScreen!=null&&forgottenScreen.session().equals(session)){forgottenScreen.apply(state);if(getScreen()!=forgottenScreen)setScreen(forgottenScreen);return;}
        releaseForgottenRoom(false);
        forgottenScreen=new com.erni.finalanswer.forgottenroom.ForgottenRoomScreen(state,realtime::serverNow,m->{
            if(realtime!=null&&realtime.connected())realtime.send("END_FORGOTTEN_ROOM",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",m.session()));});
        setScreen(forgottenScreen);
    }
    private void releaseForgottenRoom(boolean toLobby){if(forgottenScreen==null)return;var old=forgottenScreen;forgottenScreen=null;if(toLobby)showBalances();else if(getScreen()==old)setScreen(null);old.dispose();}
    private com.erni.finalanswer.cursedcards.CursedCardsScreen cardsScreen;
    /** Host: start THE CURSED CARDS for the room (server seats 4–6 connected players; the rest spectate and curse). */
    public void startCursedCards(){
        if(activeRoom==null||realtime==null||!activeRoom.host())return;
        var snapshot=realtime.snapshot();if(snapshot==null||!snapshot.has("lobbyId"))return;
        realtime.send("START_CARDS",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",snapshot.get("lobbyId").getAsString()));
    }
    private void openCursedCards(com.google.gson.JsonObject state){
        String session=state.getAsJsonObject("cursedCards").get("sessionId").getAsString();
        if(cardsScreen!=null&&cardsScreen.session().equals(session)){if(getScreen()!=cardsScreen)setScreen(cardsScreen);return;}
        releaseCursedCards(false);cardsScreen=new com.erni.finalanswer.cursedcards.CursedCardsScreen(realtime,state);setScreen(cardsScreen);
    }
    private void releaseCursedCards(boolean toLobby){if(cardsScreen==null)return;var old=cardsScreen;cardsScreen=null;if(toLobby)showBalances();else if(getScreen()==old)setScreen(null);old.dispose();}
    public void showTheLastCommand() {
        setScreen(new com.erni.finalanswer.lastcommand.TheLastCommandScreen(this));
    }

    public void showCursedBoxes() {
        if(cursedBoxes!=null){setScreen(cursedBoxes);return;}
        if(cursedLoading!=null)return;
        cursedLoading=new com.erni.finalanswer.cursedboxes.CursedBoxesLoadingScreen(scene->{
            cursedBoxes=scene;cursedLoading=null;setScreen(scene);
        },()->{cursedLoading=null;showMainMenu();});
        setScreen(cursedLoading);
    }

    private com.erni.finalanswer.cursedboxes.CursedBoxesScreen networkCursed;
    private com.erni.finalanswer.cursedboxes.CursedBoxesLoadingScreen networkCursedLoading;
    private String networkCursedSession="";
    public void startCursedBoxesMultiplayer(){
        if(activeRoom==null||!activeRoom.host()||realtime==null||!realtime.connected())return;
        var state=realtime.snapshot();if(state==null||!state.has("lobbyId"))return;
        realtime.send("START_CURSED_BOXES",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",state.get("lobbyId").getAsString()));
    }
    private void exitNetworkCursed(){
        if(realtime!=null&&realtime.connected()&&!networkCursedSession.isEmpty())realtime.send("CURSED_RETURN_TO_LOBBY",java.util.Map.of("roomCode",activeRoom.code(),"sessionId",networkCursedSession));
    }
    private void openNetworkCursed(com.google.gson.JsonObject state){
        String session=state.getAsJsonObject("cursedBoxes").get("sessionId").getAsString();
        if(session.equals(networkCursedSession)&&(networkCursed!=null||networkCursedLoading!=null)){
            var expected=networkCursed!=null?networkCursed:networkCursedLoading;if(getScreen()!=expected)setScreen(expected);return;
        }
        releaseNetworkCursed();networkCursedSession=session;
        networkCursedLoading=new com.erni.finalanswer.cursedboxes.CursedBoxesLoadingScreen(scene->{
            networkCursed=scene;networkCursedLoading=null;setScreen(scene);
            new com.erni.finalanswer.cursedboxes.CursedBoxesMultiplayerController(scene,realtime);
        },this::exitNetworkCursed);
        setScreen(networkCursedLoading);
    }
    private void releaseNetworkCursed(){
        if(getScreen()==networkCursed||getScreen()==networkCursedLoading){if(activeRoom!=null)showBalances();else showMainMenu();}
        if(networkCursed!=null){networkCursed.dispose();networkCursed=null;}
        if(networkCursedLoading!=null){networkCursedLoading.dispose();networkCursedLoading=null;}
        networkCursedSession="";
    }

    private MainMenu mainMenu;
    private PlayScreen playScreen;
    private com.erni.finalanswer.screens.CageLobbyScreen cageLobbyScreen;
    private com.erni.finalanswer.impostor.ImpostorScreen impostorScreen;
    private RoomSettingsScreen roomSettings;
    private GenerationCodeScreen generationCode;
    private final RoomApiClient roomApi;
    private final com.erni.finalanswer.network.HostingAccess hosting;
    public FinalAnswerGame(){this(com.erni.finalanswer.network.HostingAccess.external(System.getProperty("finalanswer.server",System.getenv().getOrDefault("FINALANSWER_SERVER_URL","http://127.0.0.1:8080"))));}
    public FinalAnswerGame(com.erni.finalanswer.network.HostingAccess hosting){this.hosting=hosting;this.roomApi=new RoomApiClient(hosting);}
    public com.erni.finalanswer.network.HostingAccess getHosting(){return hosting;}
    private RoomConfiguration pendingConfiguration;
    private RoomSession activeRoom;
    private com.erni.finalanswer.network.RealtimeClient realtime;
    public com.erni.finalanswer.network.RealtimeClient getRealtime() { return realtime; }
    private String lobbyStatus = "";

    public RoomApiClient getRoomApi() {
        return roomApi;
    }

    public RoomConfiguration getPendingConfiguration() {
        return pendingConfiguration;
    }

    public com.erni.finalanswer.ui.lobby.cages.CageLobby getRoomCharacters(){return cageLobbyScreen==null?null:cageLobbyScreen.cages();}

    public RoomSession getActiveRoom() {
        return activeRoom;
    }

    public String getLobbyStatus() {
        return lobbyStatus.equals("lobby.waiting")
                ? texts.get(lobbyStatus)
                : texts.error(lobbyStatus);
    }

    public void beginRoomCreation(RoomConfiguration configuration) {
        pendingConfiguration = configuration;
        generationCode.prepareForCreation();
        showGenerationCode();
    }

    public void showPlayScreen() {
        if (activeRoom == null) return;
        if (!activeRoom.host()) { lobbyStatus="Only the host can start the game. Use the phone controller to answer."; return; }
        if (realtime == null || !realtime.connected()) { lobbyStatus="CONNECTION_LOST"; if(realtime!=null)realtime.retry(); return; }
        var state=realtime.snapshot();
        if (state == null || state.get("phase").getAsString().equals("LOBBY")) {
            if(cageLobbyScreen!=null)cageLobbyScreen.startRequested();
            realtime.send("START_GAME",java.util.Map.of("introId",com.erni.finalanswer.gameplay.intro.IntroDefinition.RUSSIAN.introId()));
        }
        else if(state.get("phase").getAsString().equals("STARTING")){showRoomLobby();cageLobbyScreen.transition(state,realtime.serverNow());}
        else openNetworkPlay();
    }
    /** Render-thread preparation, called only after the blackout frame has been presented. */
    public boolean networkPlayPrepared(){return playScreen!=null;}
    public void prepareNetworkPlay(){if(activeRoom!=null&&activeRoom.host()&&realtime!=null&&playScreen==null)playScreen=new PlayScreen(this,realtime);}
    private void openNetworkPlay() {
        prepareNetworkPlay();
        if (getScreen() != playScreen) setScreen(playScreen);
    }
    public void showRoomLobby() {
        if (activeRoom == null) { showMainMenu(); return; }
        if (activeRoom.host() && pendingSummary != null && realtime != null) { showBalances(); return; }
        if (cageLobbyScreen == null) cageLobbyScreen = new com.erni.finalanswer.screens.CageLobbyScreen(this);
        if (activeRoom.host()) com.erni.finalanswer.impostor.ImpostorAssets.prewarm(); // THE IMPOSTOR is the heaviest mode to open: decode its art while the host waits
        if(getScreen() instanceof com.erni.finalanswer.screens.BalanceScreen && !settings.reducedMotion())
            cageLobbyScreen.returnFromResults();
        if(getScreen()!=cageLobbyScreen)setScreen(cageLobbyScreen);
    }
    private com.erni.finalanswer.screens.BalanceScreen balanceScreen;
    /** Points earned in the mode that just ended (MODE_SUMMARY); shown once, before the soul balance. */
    private com.google.gson.JsonObject pendingSummary;private com.erni.finalanswer.screens.ScoreScreen scoreScreen;
    /** After a mini-game: the soul balance board, then the room lobby. */
    // players who died during the running mini-game, in the order they died, with what killed them
    private final java.util.Map<String,Boolean> aliveSeen=new java.util.HashMap<>();
    private final java.util.List<com.erni.finalanswer.deaths.DeathScreen.Death> gameDeaths=new java.util.ArrayList<>();
    private com.erni.finalanswer.deaths.DeathScreen deathScreen;
    private static com.erni.finalanswer.deaths.DeathCause deathCause(com.google.gson.JsonObject data){
        if(data.has("cursedBoxes"))return com.erni.finalanswer.deaths.DeathCause.SHOT;
        if(data.has("systemBreach")||data.has("lastCommand")||data.has("finalSecond"))return com.erni.finalanswer.deaths.DeathCause.EXPLODED;
        if(data.has("cursedCards")||data.has("forgottenRoom")||data.has("impostor"))return com.erni.finalanswer.deaths.DeathCause.CURSED;
        return null;
    }
    private void trackDeaths(com.google.gson.JsonObject data){
        var cause=deathCause(data);
        for(var e:data.getAsJsonArray("players")){var p=e.getAsJsonObject();String id=p.get("id").getAsString();
            boolean alive=!p.has("isAlive")||p.get("isAlive").getAsBoolean();Boolean was=aliveSeen.put(id,alive);
            if(cause!=null&&Boolean.TRUE.equals(was)&&!alive)gameDeaths.add(new com.erni.finalanswer.deaths.DeathScreen.Death(
                p.has("name")?p.get("name").getAsString():"?",p.has("characterId")?p.get("characterId").getAsString():"skeleton",cause));}
    }
    public void showBalances(){
        if(activeRoom==null||!activeRoom.host()||realtime==null){gameDeaths.clear();showRoomLobby();return;}
        if(!gameDeaths.isEmpty()){
            var list=java.util.List.copyOf(gameDeaths);gameDeaths.clear();
            if(deathScreen!=null)deathScreen.dispose();
            deathScreen=new com.erni.finalanswer.deaths.DeathScreen(list,getRoomCharacters(),"ru".equals(getSettings().language()),()->{
                if(deathScreen==null)return;var d=deathScreen;deathScreen=null;if(getScreen()==d)showBalances();d.dispose();});
            setScreen(deathScreen);return;
        }
        if(pendingSummary!=null){var sum=pendingSummary;pendingSummary=null;
            if(scoreScreen!=null)scoreScreen.dispose();
            scoreScreen=new com.erni.finalanswer.screens.ScoreScreen(sum,getSettings().reducedMotion(),()->{
                if(scoreScreen==null)return;var sc=scoreScreen;scoreScreen=null;if(getScreen()==sc)showBalances();sc.dispose();});
            setScreen(scoreScreen);return;
        }
        if(balanceScreen!=null){balanceScreen.dispose();balanceScreen=null;}
        var board=new com.erni.finalanswer.screens.BalanceScreen(realtime.snapshot(),"ru".equals(getSettings().language()),getSettings().reducedMotion(),()->{
            if(balanceScreen==null)return;var b=balanceScreen;balanceScreen=null;if(getScreen()==b)showRoomLobby();b.dispose();});
        balanceScreen=board;setScreen(board);
    }
    public void showImpostorLobby(){
        if(activeRoom==null || !activeRoom.host() || realtime==null || !realtime.connected())return;
        if(impostorScreen==null){impostorScreen=new com.erni.finalanswer.impostor.ImpostorScreen(this);impostorScreen.show();impostorScreen.connectSuspicion(realtime);}
        if(getScreen()!=impostorScreen)setScreen(impostorScreen);
    }
    private void releaseImpostor(){if(impostorScreen!=null){if(getScreen()==impostorScreen)showMainMenu();impostorScreen.dispose();impostorScreen=null;}}
    private static boolean isIntegrated(com.google.gson.JsonObject data){var t=data.getAsJsonObject("thinkOrDie");return t.has("integrated")&&t.get("integrated").getAsBoolean();}
    private void onRealtime(com.google.gson.JsonObject event) {
        if (activeRoom == null) return;
        String type=event.get("type").getAsString();
        var data=event.getAsJsonObject("payload");
        if (type.equals("ROOM_CLOSED")) { leaveRoom(); showMainMenu(); return; }
        // the host tells the room which language the game runs in (phones and THE BROKEN ELEVATOR follow it)
        if (activeRoom.host() && type.equals("AUTHENTICATED")) shareLanguage();
        if (type.equals("ERROR")) { Gdx.app.log("Lobby","server error "+data); lobbyStatus=data.get("code").getAsString(); if(cageLobbyScreen!=null)cageLobbyScreen.startRejected(); return; }
        if(type.equals("CURSED_ACTION_REJECTED")&&(getScreen()==cageLobbyScreen||getScreen()==networkCursedLoading)){lobbyStatus=data.get("code").getAsString();return;}
        if (!data.has("players")) return;
        if("MODE_SUMMARY".equals(type)&&data.has("modeSummary"))pendingSummary=data.getAsJsonObject("modeSummary");
        // web games (race, cage) run in the viewer over the lobby: show the results once the viewer has closed
        if(pendingSummary!=null&&activeRoom.host()&&getScreen()==cageLobbyScreen&&!data.has("webGame"))Gdx.app.postRunnable(()->{if(pendingSummary!=null&&getScreen()==cageLobbyScreen)showBalances();});
        trackDeaths(data);
        activeRoom=RoomApiClient.parse(new com.badlogic.gdx.utils.JsonReader().parse(data.toString()),activeRoom.token());
        if (cageLobbyScreen != null) {
            cageLobbyScreen.synchronize(activeRoom, lobbyStatus);
            cageLobbyScreen.cages().onRoomEvent(data, realtime == null ? System.currentTimeMillis() : realtime.serverNow());
        }
        if(activeRoom.host()&&data.has("systemBreach")){openSystemBreach(data);return;}
        if(breachDebug!=null&&!data.has("systemBreach"))releaseSystemBreach();
        // the race / Hell Cage ended (or was closed): the in-game view closes and the host is back in the game
        if(activeRoom.host()&&(type.equals("WEB_GAME_CLOSED")||data.has("webGame")&&data.get("webGame").getAsString().isEmpty()))webView.close();
        if(activeRoom.host()&&data.has("lastCommand")&&Gdx.files.internal("models/last_command/computer.glb").exists()){openLastCommand(data,false);return;}
        if(activeRoom.host()&&data.has("cursedCards")){openCursedCards(data);return;}
        if(cardsScreen!=null&&!data.has("cursedCards"))releaseCursedCards(true);
        // THINK OR DIE inside the main match stays on the play screen (current floor, characters on top)
        if(activeRoom.host()&&data.has("thinkOrDie")&&isIntegrated(data)){if(playScreen!=null&&getScreen()!=playScreen&&data.has("question"))openNetworkPlay();return;}
        if(activeRoom.host()&&data.has("thinkOrDie")){openThinkOrDie(data);return;}
        if(thinkOrDieScreen!=null&&!data.has("thinkOrDie"))releaseThinkOrDie(true);
        if(activeRoom.host()&&data.has("rareMinds")){openRareMinds(data);return;}
        if(rareMindsScreen!=null&&!data.has("rareMinds"))releaseRareMinds(true);
        if(activeRoom.host()&&data.has("finalSecond")){openFinalSecond(data);return;}
        if(finalSecondScreen!=null&&!data.has("finalSecond"))releaseFinalSecond(true);
        if(activeRoom.host()&&data.has("forgottenRoom")&&Gdx.files.internal("forgotten_room/rooms/room_01.jpg").exists()){openForgottenRoom(data);return;}
        if(forgottenScreen!=null&&!data.has("forgottenRoom"))releaseForgottenRoom(true);
        if(!lastCommandSession.isEmpty()&&!data.has("lastCommand")){lastCommandSession="";if(getScreen() instanceof com.erni.finalanswer.lastcommand.TheLastCommandScreen)showBalances();}
        if(activeRoom.host()&&data.has("cursedBoxes")){openNetworkCursed(data);return;}
        if(type.equals("CURSED_BOXES_ENDED")||!networkCursedSession.isEmpty()&&!data.has("cursedBoxes"))releaseNetworkCursed();
        if(activeRoom.host() && type.equals("IMPOSTOR_LOBBY_RETURNED")){showImpostorLobby();return;}
        if(activeRoom.host() && (data.has("impostor") || data.has("impostorLobby")) && (type.equals("IMPOSTOR_STARTED") || type.equals("IMPOSTOR_REPLAY_READY") || type.equals("AUTHENTICATED"))){showImpostorLobby();return;}
        if(activeRoom.host() && data.has("phase") && data.get("phase").getAsString().equals("STARTING")){
            showRoomLobby();cageLobbyScreen.transition(data,realtime.serverNow());
            // Heavy scene construction is queued by the lobby only after a fully black frame.
        }
        if(activeRoom.host()&&data.has("phase")&&data.get("phase").getAsString().equals("GAME_FINISHED")&&!data.has("question")&&cageLobbyScreen!=null)cageLobbyScreen.abortIntro();
        if (activeRoom.host() && data.has("question") && (type.equals("QUESTION_STARTED") || type.equals("AUTHENTICATED") || getScreen()==cageLobbyScreen)) openNetworkPlay();
    }

    private RoomSession hostSeat;
    /** Settings → "Host plays from this PC": seat the host as a player and open the controller in the browser, already joined. */
    private void openHostSeat(RoomSession room,String password){
        if(hostSeat!=null){roomApi.leave(hostSeat);hostSeat=null;}
        String name=settings.language().equals("ru")?Localization.tr("Ведущий", "Host"):"Host";
        roomApi.join(room.code(),name,password==null?"":password,seat->{
            if(activeRoom==null||!activeRoom.code().equals(room.code())){roomApi.leave(seat);return;}
            hostSeat=seat;var json=new com.google.gson.JsonObject();json.addProperty("code",seat.code());json.addProperty("token",seat.token());json.addProperty("name",name);
            String blob=java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(json.toString().getBytes(java.nio.charset.StandardCharsets.UTF_8));
            Gdx.net.openURI(roomApi.baseUrl().replaceAll("/+$","")+"/#seat="+blob);
        },error->{lobbyStatus=error;Gdx.app.log("Lobby","host seat failed: "+error);});
    }

    public void activateRoom(RoomSession room) {
        String hostPassword=pendingConfiguration==null?"":pendingConfiguration.password();
        releaseNetworkCursed();releaseImpostor();
        if (activeRoom != null && !activeRoom.token().equals(room.token()))
            roomApi.leave(activeRoom);
        if (realtime != null) realtime.close();
        if (playScreen != null) { if (getScreen()==playScreen) showMainMenu(); playScreen.dispose(); playScreen=null; }
        activeRoom = room;
        realtime=new com.erni.finalanswer.network.RealtimeClient(roomApi.baseUrl(),room.code(),room.token(),this::onRealtime,status -> lobbyStatus=status);
        pendingConfiguration = null;
        lobbyStatus = "lobby.waiting";
        showRoomLobby();
        if(room.host()&&settings.hostPlays())openHostSeat(room,hostPassword);
    }

    public void leaveRoom() {
        if(hostSeat!=null){roomApi.leave(hostSeat);hostSeat=null;}
        releaseNetworkCursed();releaseImpostor();
        roomApi.leave(activeRoom);
        if (realtime != null) { realtime.close(); realtime=null; }
        if (playScreen != null) { if (getScreen()==playScreen) showMainMenu(); playScreen.dispose(); playScreen=null; }
        activeRoom = null;
        if (cageLobbyScreen != null) cageLobbyScreen.synchronize(null, "");
        lobbyStatus = "";
    }

    public void discardPendingConfiguration() {
        pendingConfiguration = null;
    }

    private com.erni.finalanswer.audio.GameAudio audio;
    private com.erni.finalanswer.audio.UiAudioCapture uiAudio;
    public com.erni.finalanswer.audio.GameAudio getAudio(){return audio;}
    @Override public void setScreen(com.badlogic.gdx.Screen screen){super.setScreen(screen);attachUiAudio();}
    private void attachUiAudio(){if(uiAudio!=null&&Gdx.input.getInputProcessor() instanceof com.badlogic.gdx.scenes.scene2d.Stage stage)uiAudio.attach(stage);}
    @Override public void pause(){if(audio!=null)audio.pause(true);super.pause();}
    @Override public void resume(){super.resume();if(audio!=null)audio.pause(false);}

    /** Standalone development viewers can defer menus; normal application startup is unchanged. */
    protected boolean preloadMenuScreens(){return true;}

    @Override
    public void create() {
        audio=new com.erni.finalanswer.audio.GameAudio();uiAudio=new com.erni.finalanswer.audio.UiAudioCapture(audio);
        settingsStore = new SettingsStore();
        settings = settingsStore.load();
        settingsStore.loadAudio(com.erni.finalanswer.audio.AudioMix.GLOBAL);
        texts = new Localization(settings.language());
        displayManager = new DisplayManager();
        try {
            displayManager.apply(settings);
        } catch (RuntimeException error) {
            settings = GameSettings.defaults();
            displayManager.apply(settings);
        }
        // Warm the bounded menu cache before enabling input on the first screen.
        // Display-sized textures keep the three screens smaller than the former full-size UI.
        if(preloadMenuScreens()){
            mainMenu = new MainMenu(this);
            roomSettings = new RoomSettingsScreen(this);
            generationCode = new GenerationCodeScreen(this);
            settingsScreen = new SettingsScreen(this);
        }
        previewLanguage(settings.language());
        refreshMotion();
        if(preloadMenuScreens())showMainMenu();
    }

    public void showMainMenu() {
        if (mainMenu == null) mainMenu = new MainMenu(this);
        setScreen(mainMenu);
    }

    public void showRoomSettings() {
        if (roomSettings == null) roomSettings = new RoomSettingsScreen(this);
        roomSettings.resetForNewRoom();
        setScreen(roomSettings);
    }

    public void showGenerationCode() {
        if (generationCode == null) generationCode = new GenerationCodeScreen(this);
        if (pendingConfiguration == null) generationCode.prepareForCreation();
        setScreen(generationCode);
    }

    @Override
    public void render() {
        if (Gdx.input.isKeyJustPressed(Input.Keys.F11)
                && !(getScreen() instanceof com.erni.finalanswer.cursedboxes.CursedBoxesScreen)
                && !(getScreen() instanceof com.erni.finalanswer.cursedboxes.CursedBoxesLoadingScreen)
                && getScreen() != settingsScreen
                && !displayManager.isChanging()) {
            GameSettings previous = settings;
            try {
                commitSettings(settings.withFullscreen(!Gdx.graphics.isFullscreen()));
            } catch (RuntimeException error) {
                displayManager.apply(previous);
            }
        }
        attachUiAudio();
        audio.uiGain(getScreen() instanceof com.erni.finalanswer.impostor.ImpostorScreen screen?screen.uiAudioGain():1);
        audio.room(getScreen() instanceof com.erni.finalanswer.screens.CageLobbyScreen lobby&&lobby.introAmbience()||getScreen() instanceof com.erni.finalanswer.cursedboxes.CursedBoxesScreen);
        audio.environmentGain(getScreen() instanceof com.erni.finalanswer.screens.CageLobbyScreen lobby?lobby.introAmbienceGain():1);
        audio.cagesGain(getScreen() instanceof com.erni.finalanswer.screens.CageLobbyScreen lobby&&lobby.introActive()?.15f:1);
        audio.update(Gdx.graphics.getDeltaTime());
        // Active lobbies use push snapshots; HTTP heartbeat is retained for the generation screen.
        // Every host screen goes through the same cinematic finish (bloom, grade, grain, vignette).
        if(cinematic==null)cinematic=new com.erni.finalanswer.ui.effects.CinematicPost();
        if(!settings.reducedMotion())cinematic.update(Gdx.graphics.getDeltaTime());
        cinematic.beginFrame();
        try{super.render();}finally{cinematic.endFrame();}
    }
    private com.erni.finalanswer.ui.effects.CinematicPost cinematic;

    @Override
    public void dispose() {
        // Game.dispose hides the current screen but does not dispose cached screens.
        if (realtime != null) realtime.close();
        if(breachDebug!=null){breachDebug.dispose();breachDebug=null;}
        if (cinematic != null) cinematic.dispose();
        roomApi.close();hosting.close();
        if (getScreen() instanceof com.erni.finalanswer.lastcommand.TheLastCommandScreen preview) preview.dispose();
        super.dispose();
        if(networkCursed!=null)networkCursed.dispose();
        if(networkCursedLoading!=null)networkCursedLoading.dispose();
        if (cursedBoxes != null) cursedBoxes.dispose();
        if (cursedLoading != null) cursedLoading.dispose();
        if (cageLobbyScreen != null) cageLobbyScreen.dispose();
        if (mainMenu != null) mainMenu.dispose();
        if (roomSettings != null) roomSettings.dispose();
        if (generationCode != null) generationCode.dispose();
        if (playScreen != null) playScreen.dispose();
        if (settingsScreen != null) settingsScreen.dispose();
        if (impostorScreen != null) impostorScreen.dispose();
        if(audio!=null)audio.close();
    }
}
