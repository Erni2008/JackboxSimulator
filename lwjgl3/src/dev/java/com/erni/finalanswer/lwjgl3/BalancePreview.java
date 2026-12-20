package com.erni.finalanswer.lwjgl3;

import com.badlogic.gdx.Game;
import com.badlogic.gdx.Gdx;
import com.badlogic.gdx.backends.lwjgl3.Lwjgl3Application;
import com.badlogic.gdx.backends.lwjgl3.Lwjgl3ApplicationConfiguration;
import com.badlogic.gdx.graphics.Pixmap;
import com.badlogic.gdx.graphics.PixmapIO;
import com.badlogic.gdx.utils.ScreenUtils;
import com.erni.finalanswer.screens.BalanceScreen;
import com.google.gson.JsonParser;

/** Dev preview of the between-games soul balance board. -Pbal.capture=/abs/file.png grabs the settled board and exits. */
public final class BalancePreview {
    public static void main(String[] args){
        String capture=System.getProperty("bal.capture","");
        var c=new Lwjgl3ApplicationConfiguration();c.setTitle("FINAL ANSWER / баланс душ");c.setWindowedMode(1600,900);c.setForegroundFPS(60);
        String json="{\"players\":[{\"name\":\"Тыква\",\"characterId\":\"pumpkin\",\"souls\":40},{\"name\":\"Skelly\",\"characterId\":\"skeleton\",\"souls\":120},"
            +"{\"name\":\"Призрак\",\"characterId\":\"ghost\",\"souls\":0},{\"name\":\"Доктор\",\"characterId\":\"plague_doctor\",\"souls\":75},"
            +"{\"name\":\"Граф\",\"characterId\":\"dracula\",\"souls\":40},{\"name\":\"Вуду\",\"characterId\":\"voodoo\",\"souls\":10}]}";
        var sample=JsonParser.parseString(json).getAsJsonObject();
        boolean stress="1".equals(System.getenv("FA_BAL_STRESS"));
        if(stress){
            var players=sample.getAsJsonArray("players");
            players.add(JsonParser.parseString("{\"name\":\"Очень длинное имя участника комнаты\",\"characterId\":\"puppeteer\",\"souls\":121}"));
            players.add(JsonParser.parseString("{\"name\":\"Zombie\",\"characterId\":\"zombie\",\"souls\":12345678901}"));
        }
        new Lwjgl3Application(new Game(){
            final boolean transition="1".equals(System.getenv("FA_BAL_TRANSITION"));
            int frame;
            void open(){
                var previous=getScreen();
                if(previous!=null&&transition&&!capture.isEmpty()){
                    if(frame<301||frame>311)throw new AssertionError("Unexpected handoff at "+frame);
                    Gdx.app.log("Balance","PASS: skip handoff at frame "+frame);
                    Gdx.app.exit();
                    return;
                }
                setScreen(new BalanceScreen(sample,true,"1".equals(System.getenv("FA_BAL_REDUCED")),this::open));
                if(previous!=null)previous.dispose();
            }
            @Override public void dispose(){getScreen().dispose();}
            @Override public void create(){open();}
            @Override public void render(){if(capture.isEmpty()){super.render();return;}
                if(transition&&frame==300){
                    Gdx.input.getInputProcessor().keyDown(com.badlogic.gdx.Input.Keys.SPACE);
                    Gdx.input.getInputProcessor().keyDown(com.badlogic.gdx.Input.Keys.SPACE);
                }
                getScreen().render(1f/60);frame++;
                if(frame>312)throw new AssertionError("Missing balance handoff");
                if(frame==(transition?305:301)){Pixmap p=ScreenUtils.getFrameBufferPixmap(0,0,Gdx.graphics.getBackBufferWidth(),Gdx.graphics.getBackBufferHeight());
                    var px=p.getPixels();for(int i=3;i<px.limit();i+=4)px.put(i,(byte)255);PixmapIO.writePNG(Gdx.files.absolute(capture),p,-1,true);p.dispose();if(!transition)Gdx.app.exit();}}
        },c);
    }
}
