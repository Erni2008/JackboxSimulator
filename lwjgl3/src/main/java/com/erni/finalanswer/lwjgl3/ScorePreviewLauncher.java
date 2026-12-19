package com.erni.finalanswer.lwjgl3;

import com.badlogic.gdx.backends.lwjgl3.*;
import com.badlogic.gdx.Gdx;
import com.badlogic.gdx.graphics.Pixmap;
import com.badlogic.gdx.graphics.PixmapIO;
import com.erni.finalanswer.FinalAnswerGame;
import com.erni.finalanswer.screens.ScoreScreen;
import com.google.gson.JsonParser;

/** Developer preview of the ROUND RESULTS screen with a sample table; replays on close. ./gradlew :lwjgl3:scorePreview */
public final class ScorePreviewLauncher {
    private static final String SAMPLE="{\"mode\":\"race\",\"rows\":["
        +"{\"name\":\"Ann\",\"characterId\":\"pumpkin\",\"earned\":1200,\"total\":3400},"
        +"{\"name\":\"Bob\",\"characterId\":\"skeleton\",\"earned\":800,\"total\":2100},"
        +"{\"name\":\"Cid\",\"characterId\":\"dracula\",\"earned\":600,\"total\":2600},"
        +"{\"name\":\"Dee\",\"characterId\":\"voodoo\",\"earned\":400,\"total\":900},"
        +"{\"name\":\"Eve\",\"characterId\":\"ghost\",\"earned\":0,\"total\":2500},"
        +"{\"name\":\"Gus\",\"characterId\":\"zombie\",\"earned\":50,\"total\":700}]}";
    public static void main(String[] args) {
        if (StartupHelper.startNewJvmIfRequired()) return;
        var config = new Lwjgl3ApplicationConfiguration();
        config.setTitle("Final Answer - Round Results Preview");
        config.setWindowedMode(1600, 900);
        new Lwjgl3Application(new FinalAnswerGame() {
            @Override public void create() {super.create();replay();}
            private final String output=System.getenv("FA_SCORE_CAPTURE");
            private int frame;
            @Override public void render(){
                if(output==null){super.render();return;}
                getScreen().render(1f/60);
                frame++;
                if(frame==80||frame==322||frame==380||frame==465){
                    Pixmap shot=Pixmap.createFromFrameBuffer(0,0,Gdx.graphics.getBackBufferWidth(),Gdx.graphics.getBackBufferHeight());
                    try{PixmapIO.writePNG(Gdx.files.absolute(output+"/score-"+frame+".png"),shot,6,true);}
                    finally{shot.dispose();}
                }
                if(frame==465)Gdx.app.exit();
            }
            private void replay(){var old=getScreen();setScreen(new ScoreScreen(JsonParser.parseString(SAMPLE).getAsJsonObject(),"1".equals(System.getenv("FA_SCORE_REDUCED")),this::replay));if(old instanceof ScoreScreen s)s.dispose();}
        }, config);
    }
}
