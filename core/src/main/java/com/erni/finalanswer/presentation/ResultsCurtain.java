package com.erni.finalanswer.presentation;

import com.badlogic.gdx.graphics.GL20;
import com.badlogic.gdx.Gdx;
import com.badlogic.gdx.graphics.glutils.ShapeRenderer;
import com.badlogic.gdx.math.MathUtils;

/** Covers the outgoing frame before the next screen loads. Uses the board's existing renderer. */
public final class ResultsCurtain {
    private static final float CLOSE=.52f, SKIP=.16f, OPEN=.46f;
    private float skipAt=Float.POSITIVE_INFINITY, skipFrom;
    private boolean posted;

    public void skip(float time,float deadline){
        if(Float.isFinite(skipAt))return;
        skipFrom=progress(time,deadline);
        skipAt=time;
    }

    public float progress(float time,float deadline){
        float automatic=1-(deadline-time)/CLOSE;
        float manual=skipFrom+(1-skipFrom)*(time-skipAt)/SKIP;
        return MathUtils.clamp(Math.max(automatic,manual),0,1);
    }

    public boolean finish(float time,float deadline,boolean reduced){
        if(posted || (progress(time,deadline)<1 && !(reduced&&time>=skipAt)))return false;
        posted=true;
        return true;
    }

    public static float darkness(float sinceArrival){
        float t=MathUtils.clamp(sinceArrival/OPEN,0,1);
        return 1-t*t*(3-2*t);
    }

    public void draw(ShapeRenderer shapes,float width,float height,float time,float deadline,boolean reduced){
        if(reduced)return;
        float p=progress(time,deadline);
        if(p<=0)return;
        float t=p*p*(3-2*p),h=height*.5f*t;
        Gdx.gl.glEnable(GL20.GL_BLEND);
        Gdx.gl.glBlendFunc(GL20.GL_SRC_ALPHA,GL20.GL_ONE_MINUS_SRC_ALPHA);
        shapes.begin(ShapeRenderer.ShapeType.Filled);
        shapes.setColor(0,0,0,t);
        shapes.rect(0,0,width,height);
        shapes.setColor(.024f*(1-t),.012f*(1-t),.008f*(1-t),1);
        shapes.rect(0,0,width,h);
        shapes.rect(0,height-h,width,h);
        float light=4*t*(1-t);
        float length=width*(1-t*t);
        shapes.setColor(.96f,.63f,.28f,.72f*light);
        shapes.rect((width-length)/2,h-2,length,2);
        shapes.rect((width-length)/2,height-h,length,2);
        shapes.end();
        Gdx.gl.glDisable(GL20.GL_BLEND);
    }
}
