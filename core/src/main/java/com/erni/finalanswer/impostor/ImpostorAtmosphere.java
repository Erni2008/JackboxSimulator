package com.erni.finalanswer.impostor;

import com.badlogic.gdx.graphics.*;
import com.badlogic.gdx.math.MathUtils;
import com.badlogic.gdx.graphics.g2d.Batch;
import com.badlogic.gdx.scenes.scene2d.*;
import com.badlogic.gdx.utils.Disposable;
import com.erni.finalanswer.presentation.PhaseTransition;

/** Fixed dust pool at the room margins; one cached texture per layer, allocated only once. */
public final class ImpostorAtmosphere extends Actor implements Disposable {
    private final Texture pixel;
    private final com.erni.finalanswer.ui.effects.CinematicFrame frame;
    private final float[] x=new float[22],y=new float[22];
    private float time;
    private boolean reduced;
    private final PhaseTransition transition;
    private final boolean foreground;
    public ImpostorAtmosphere(PhaseTransition transition,boolean foreground){
        this.transition=transition;this.foreground=foreground;frame=foreground?null:new com.erni.finalanswer.ui.effects.CinematicFrame();
        pixel=createTexture(foreground);
        setBounds(0,0,1920,1080);setTouchable(Touchable.disabled);setName(foreground?"cinematicVeil":"ambientDust");
        for(int i=0;i<x.length;i++){x[i]=i%2==0?18+(i*71)%110:1902-(i*71)%110;y[i]=(i*137)%1080;}
    }
    private static Texture createTexture(boolean veil) {
        int size=veil?1:64;
        Pixmap map=new Pixmap(size,size,Pixmap.Format.RGBA8888);
        try {
            map.setBlending(Pixmap.Blending.None);
            for(int j=0;j<size;j++) for(int i=0;i<size;i++){
                float u=(2*i+1f)/size-1, v=(2*j+1f)/size-1;
                float falloff=Math.max(0,1-u*u-v*v);
                map.drawPixel(i,j,Color.rgba8888(1,1,1,falloff*falloff*falloff));
            }
            Texture texture=new Texture(map);
            texture.setFilter(Texture.TextureFilter.Linear,Texture.TextureFilter.Linear);
            return texture;
        } finally { map.dispose(); }
    }

    public void update(float delta,boolean reduced){
        this.reduced=reduced;
        if(!reduced&&Float.isFinite(delta)) time=(time+Math.max(0,delta))%360f;
    }

    @Override public void draw(Batch batch,float alpha){
        float old=batch.getPackedColor();
        if(foreground){
            float opacity=transition.opacity();
            if(opacity>0){
                batch.setColor(.025f,.004f,.012f,opacity*alpha);
                batch.draw(pixel,0,0,1920,1080);
            }
        } else {
            frame.draw(batch,getWidth(),getHeight(),alpha);
            // Grazing light stays outside the central evidence and role cards.
            batch.setColor(1,.51f,.19f,.105f*alpha);
            batch.draw(pixel,-370,20,900,930);
            batch.setColor(.31f,.52f,.75f,.085f*alpha);
            batch.draw(pixel,1370,310,900,990);
            if(!reduced) drawDust(batch,alpha);
        }
        batch.setPackedColor(old);
    }

    private void drawDust(Batch batch,float alpha){
        // Integer cycles close both drift and height at the clock wrap.
        float cycle=time/360f;
        for(int i=0;i<x.length;i++){
            float phase=y[i]/1080f+cycle*(1+i%3);
            phase-=MathUtils.floor(phase);
            float drift=MathUtils.sin(MathUtils.PI2*cycle*(5+i%4)+i);
            float size=4+i%4;
            float opacity=alpha*MathUtils.sin(MathUtils.PI*phase)*(.19f+.06f*drift);
            if((i&1)==0) batch.setColor(1,.78f,.48f,opacity);
            else batch.setColor(.73f,.84f,1,opacity);
            batch.draw(pixel,x[i]+drift*14,phase*1080,size,size);
        }

    }
    @Override public void dispose(){pixel.dispose();if(frame!=null)frame.dispose();}
}
