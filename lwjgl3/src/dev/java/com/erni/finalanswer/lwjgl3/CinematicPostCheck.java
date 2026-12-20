package com.erni.finalanswer.lwjgl3;

import com.badlogic.gdx.ApplicationAdapter;
import com.badlogic.gdx.Gdx;
import com.badlogic.gdx.backends.lwjgl3.Lwjgl3Application;
import com.badlogic.gdx.backends.lwjgl3.Lwjgl3ApplicationConfiguration;
import com.badlogic.gdx.graphics.GL20;
import com.badlogic.gdx.graphics.Pixmap;
import com.badlogic.gdx.graphics.profiling.GLProfiler;
import com.erni.finalanswer.ui.effects.CinematicPost;

/** Exercise the shared host compositor on a real GL context, including state left by a scene. */
public final class CinematicPostCheck extends ApplicationAdapter {
    public static void main(String[] args) {
        var config=new Lwjgl3ApplicationConfiguration();
        config.setWindowedMode(480,270);
        config.setInitialVisible(false);
        config.disableAudio(true);
        new Lwjgl3Application(new CinematicPostCheck(),config);
    }

    private CinematicPost post;
    private GLProfiler profiler;
    private int draws;

    private int sample(float red,boolean bloom){
        post.look.bloom=bloom?.42f:0;
        profiler.reset();
        post.beginFrame();
        if(!CinematicPost.frameActive)throw new AssertionError("Missing offscreen frame");
        Gdx.gl.glClearColor(.15f,.15f,.15f,1);
        Gdx.gl.glClear(GL20.GL_COLOR_BUFFER_BIT);
        Gdx.gl.glClearColor(red,0,0,1);
        post.endFrame();
        if(CinematicPost.frameActive)throw new AssertionError("Frame still active");
        draws=profiler.getDrawCalls();
        Pixmap pixel=Pixmap.createFromFrameBuffer(120,80,1,1);
        try{return pixel.getPixel(0,0);}finally{pixel.dispose();}
    }

    @Override public void create(){
        profiler=new GLProfiler(Gdx.graphics);
        profiler.enable();
        post=new CinematicPost();
        post.look.grain=0;
        int neutral=sample(0,true),full=draws;
        int tinted=sample(1,true);
        if(neutral!=tinted)throw new AssertionError("Clear color leaked: "+Integer.toHexString(neutral)+" vs "+Integer.toHexString(tinted));
        int plain=sample(1,false);
        if(plain!=neutral||draws!=1)throw new AssertionError("Unexpected no-bloom output or draw count: "+draws);
        int without=draws;
        // Put the same patch above threshold to prove the glow still contributes after toggling.
        post.look.threshold=0;
        int glowing=sample(0,true);
        if((glowing>>>24)<=(plain>>>24)||glowing!=sample(1,true))
            throw new AssertionError("Bloom missing or unstable after re-enabling");
        System.out.println("PASS: stable GL output, draws with bloom="+full+", without="+without);
        Gdx.app.exit();
    }
    @Override public void dispose(){post.dispose();profiler.disable();}
}
