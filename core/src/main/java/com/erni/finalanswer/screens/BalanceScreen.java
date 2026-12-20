package com.erni.finalanswer.screens;

import com.erni.finalanswer.ui.RuntimeTextures;

import com.badlogic.gdx.Gdx;
import com.erni.finalanswer.presentation.ResultsCurtain;
import com.badlogic.gdx.InputAdapter;
import com.badlogic.gdx.ScreenAdapter;
import com.badlogic.gdx.graphics.Color;
import com.badlogic.gdx.graphics.GL20;
import com.badlogic.gdx.graphics.Texture;
import com.badlogic.gdx.graphics.g2d.BitmapFont;
import com.badlogic.gdx.graphics.g2d.GlyphLayout;
import com.badlogic.gdx.graphics.g2d.SpriteBatch;
import com.badlogic.gdx.graphics.glutils.ShapeRenderer;
import com.badlogic.gdx.math.MathUtils;
import com.badlogic.gdx.utils.Align;
import com.badlogic.gdx.utils.viewport.FitViewport;
import com.erni.finalanswer.ui.UiFonts;
import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Between mini-games: every player's soul balance, richest at the top, broke players at the bottom. Rows arrive from
 * the bottom of the table up so the leader lands last, balances count up, and the screen leaves on its own (or on a
 * key / click once the table has settled).
 */
public final class BalanceScreen extends ScreenAdapter {
    private static final float W=1920,H=1080,ROW=96,GAP=14,STAGGER=.22f,ROW_IN=.55f,COUNT=1.1f,HOLD=6f;
    private record Row(String name,String character,long souls,int rank){}

    private final boolean reduced;
    private final Texture room;
    private final float rowHeight,top;
    private final String[] values;
    private final long[] totals;
    private final float[] nameScale;
    private static final Color GOLD=new Color(1,.76f,.34f,1),COPPER=new Color(.74f,.49f,.31f,1),
        ASH=new Color(.69f,.32f,.26f,1);
    private final Runnable done;private final boolean ru;
    private final List<Row> rows=new ArrayList<>();
    private final Map<String,Texture> portraits=new HashMap<>();
    private final FitViewport view=new FitViewport(W,H);
    private final SpriteBatch batch=new SpriteBatch();private final ShapeRenderer shapes=new ShapeRenderer();
    private final BitmapFont title=UiFonts.question(78),name=UiFonts.nameplate(42),number=UiFonts.question(56),small=UiFonts.nameplate(24);
    private final GlyphLayout glyphs=new GlyphLayout();
    private float time;
    private final ResultsCurtain curtain=new ResultsCurtain();

    public BalanceScreen(JsonObject snapshot,boolean ru,Runnable done){
        this(snapshot,ru,false,done);
    }

    public BalanceScreen(JsonObject snapshot,boolean ru,boolean reduced,Runnable done){
        this.done=done;this.ru=ru;this.reduced=reduced;
        String background="forgotten_room/rooms/room_01.jpg";
        room=Gdx.files.internal(background).exists()?RuntimeTextures.load(background):null;
        List<Row> raw=new ArrayList<>();
        if(snapshot!=null&&snapshot.has("players"))for(var e:snapshot.getAsJsonArray("players")){var p=e.getAsJsonObject();
            String n=p.has("name")?p.get("name").getAsString():"?";String c=p.has("characterId")?p.get("characterId").getAsString():"";
            raw.add(new Row(n,c,p.has("souls")?Math.max(0,p.get("souls").getAsLong()):0,0));}
        raw.sort((a,b)->a.souls!=b.souls?Long.compare(b.souls,a.souls):a.name.compareToIgnoreCase(b.name));
        int rank=0;long prev=-1;
        for(Row r:raw){if(r.souls!=prev){rank++;prev=r.souls;}rows.add(new Row(r.name,r.character,r.souls,rank));}
        int count=rows.size();
        rowHeight=Math.min(ROW,(810f+GAP)/Math.max(count,1)-GAP);
        top=505+(count*(rowHeight+GAP)-GAP)/2;
        values=new String[count];totals=new long[count];
        nameScale=new float[count];
        for(int i=0;i<count;i++){
            glyphs.setText(name,rows.get(i).name);
            nameScale[i]=MathUtils.clamp(525/Math.max(1,glyphs.width),.72f,1);
        }
        for(Row r:rows){var f=Gdx.files.internal("forgotten_room/portraits/"+r.character+".png");
            if(!r.character.isEmpty()&&!portraits.containsKey(r.character)&&f.exists()){var t=new Texture(f,true);t.setFilter(Texture.TextureFilter.MipMapLinearLinear,Texture.TextureFilter.Linear);portraits.put(r.character,t);}}
    }

    private float settled(){return .9f+STAGGER*Math.max(0,rows.size()-1)+ROW_IN+COUNT;}
    private void leave(){curtain.skip(time,settled()+HOLD);}

    @Override public void show(){
        Gdx.input.setInputProcessor(new InputAdapter(){
            @Override public boolean keyDown(int k){if(time>settled())leave();return true;}
            @Override public boolean touchDown(int x,int y,int p,int b){if(time>settled())leave();return true;}
        });
    }
    @Override public void resize(int w,int h){view.update(w,h,true);}

    @Override public void render(float dt){
        time+=Math.min(dt,.1f);

        Gdx.gl.glClearColor(0,0,0,1);Gdx.gl.glClear(GL20.GL_COLOR_BUFFER_BIT);
        view.apply();
        float out=1,ta=MathUtils.clamp(time/.5f,0,1)*out;
        float tx=W/2-560,tw=1120;
        batch.setProjectionMatrix(view.getCamera().combined);
        if(room!=null){
            float scale=Math.max(W/room.getWidth(),H/room.getHeight());
            float w=room.getWidth()*scale,h=room.getHeight()*scale;
            batch.begin();
            batch.setColor(.63f,.59f,.57f,ta);
            batch.draw(room,(W-w)/2,(H-h)/2,w,h);
            batch.setColor(Color.WHITE);batch.end();
        }
        Gdx.gl.glEnable(GL20.GL_BLEND);Gdx.gl.glBlendFunc(GL20.GL_SRC_ALPHA,GL20.GL_ONE_MINUS_SRC_ALPHA);
        shapes.setProjectionMatrix(view.getCamera().combined);shapes.begin(ShapeRenderer.ShapeType.Filled);
        // Window motes stay in the margins, away from names and scores.
        if(!reduced)for(int j=0;j<32;j++){
            float phase=(time*(.035f+.006f*(j%4))+j*.618f)%1;
            float dx=86+(j*73)%251+14*MathUtils.sin(time*.7f+j);
            float light=.48f*ta*MathUtils.sin(phase*MathUtils.PI);
            if(j%2==0)shapes.setColor(.64f,.8f,1,light);
            else shapes.setColor(1,.68f,.32f,light);
            shapes.circle(j%2==0?dx:W-dx,170+phase*670,1+j%3,8);
        }
        shapes.setColor(.032f,.018f,.015f,.68f*ta);
        shapes.rect(tx-36,76,tw+72,965);
        float span=596*(reduced?ta:ease(MathUtils.clamp(time/.65f,0,1)));
        shapes.setColor(.85f,.6f,.31f,.8f*ta);
        shapes.rect(W/2-span,1040,span*2,2);
        shapes.rect(W/2-span,76,span*2,2);
        for(int i=0;i<rows.size();i++){
            Row r=rows.get(i);
            float a=appear(i)*out;
            if(a<=0)continue;
            float y=top-i*(rowHeight+GAP)-rowHeight,x=tx+shift(a);
            boolean lead=r.rank==1&&r.souls>0;
            Color metal=lead?GOLD:r.souls==0?ASH:COPPER;
            shapes.setColor(0,0,0,.52f*a);shapes.rect(x+3,y-5,tw,rowHeight);
            shapes.setColor(lead?.24f:.104f,lead?.138f:.067f,.054f,.96f*a);
            shapes.rect(x,y,tw,rowHeight);
            shapes.setColor(metal.r,metal.g,metal.b,.48f*a);
            shapes.rect(x,y+rowHeight-2,tw,2);
            shapes.rect(x+201,y+12,1,rowHeight-24);
            shapes.setColor(metal.r,metal.g,metal.b,a);
            shapes.rect(x,y,6,rowHeight);
            float mid=y+rowHeight/2;
            shapes.setColor(metal.r,metal.g,metal.b,.68f*a);
            shapes.circle(x+150,mid,rowHeight/2-3,48);
            shapes.setColor(.064f,.032f,.026f,a);
            shapes.circle(x+150,mid,rowHeight/2-5,48);
            float progress=countProgress(i);
            float ratio=(float)r.souls/Math.max(1,rows.get(0).souls);
            float length=ratio*progress*530;
            shapes.setColor(.025f,.012f,.008f,a);shapes.rect(x+222,y+10,530,4);
            shapes.setColor(metal.r,metal.g,metal.b,.92f*a);shapes.rect(x+222,y+10,length,4);
            if(!reduced&&progress>0&&progress<1&&length>0){
                float tip=x+222+length;
                shapes.setColor(1,.68f,.24f,.24f*a);shapes.circle(tip,y+12,10,16);
                shapes.setColor(1,.92f,.65f,a);shapes.circle(tip,y+12,3,10);
            }
            if(lead&&!reduced){
                float t=(time-start(i)-COUNT)/.85f;
                if(t>0&&t<1){
                    float cx=x+tw*t;
                    shapes.setColor(1,.83f,.46f,MathUtils.sin(t*MathUtils.PI)*a);
                    shapes.rect(cx-12,y+rowHeight-2,24,2);
                    shapes.rect(cx-1,y+rowHeight-7,2,12);
                }
            }
        }
        shapes.end();
        batch.begin();
        title.setColor(.96f,.78f,.42f,ta);
        title.draw(batch,ru?"БАЛАНС ДУШ":"SOUL BALANCE",0,1012,W,Align.center,false);
        for(int i=0;i<rows.size();i++){Row r=rows.get(i);float a=appear(i)*out;if(a<=0)continue;
            float y=top-i*(rowHeight+GAP)-rowHeight,x=tx+shift(a),mid=y+rowHeight/2;
            boolean lead=r.rank==1&&r.souls>0,broke=r.souls==0;
            number.setColor(lead?1f:.8f,lead?.8f:.76f,lead?.36f:.7f,a*(broke?.55f:1));
            number.draw(batch,String.valueOf(r.rank),x+30,mid+number.getCapHeight()/2,60,Align.center,false);
            Texture t=portraits.get(r.character);
            if(t!=null){batch.setColor(1,1,1,a*(broke?.55f:1));batch.draw(t,x+150-(rowHeight-12)/2,y+6,rowHeight-12,rowHeight-12);batch.setColor(Color.WHITE);}
            name.setColor(broke?.6f:.95f,broke?.58f:.93f,broke?.58f:.9f,a);
            name.getData().setScale(nameScale[i]);
            glyphs.setText(name,r.name,0,r.name.length(),name.getColor(),530,Align.left,false,"...");
            name.draw(batch,glyphs,x+222,mid+name.getCapHeight()/2+5);
            name.getData().setScale(1);
            float c=countProgress(i);
            long shown=c>=1?r.souls:Math.round(r.souls*(double)c);
            if(values[i]==null||shown!=totals[i]){
                totals[i]=shown;values[i]=Long.toString(shown);
            }
            number.setColor(broke?.88f:lead?1f:.92f,broke?.46f:lead?.82f:.88f,broke?.4f:lead?.4f:.84f,a);
            glyphs.setText(number,values[i]);
            number.getData().setScale(Math.min(1,230/Math.max(1,glyphs.width)));
            number.draw(batch,values[i],x+tw-345,mid+number.getCapHeight()/2,230,Align.right,false);
            number.getData().setScale(1);
            small.setColor(.7f,.62f,.55f,.85f*a);
            small.draw(batch,ru?soulUnit(shown):shown==1?"soul":"souls",x+tw-96,mid+small.getCapHeight()/2,80,Align.left,false);}
        if(rows.isEmpty()){small.setColor(.7f,.7f,.7f,ta);small.draw(batch,ru?"Нет игроков":"No players",0,H/2,W,Align.center,false);}
        if(time>settled()){small.setColor(.91f,.8f,.67f,.9f*MathUtils.clamp((time-settled())/.6f,0,1)*out);
            small.draw(batch,ru?"нажмите любую клавишу":"press any key",0,52,W,Align.center,false);}
        batch.end();
        float deadline=settled()+HOLD;
        curtain.draw(shapes,W,H,time,deadline,reduced);
        if(curtain.finish(time,deadline,reduced))Gdx.app.postRunnable(done);
    }
    private static String soulUnit(long count){
        long last=count%10;
        if(count%100>=11&&count%100<=14)return "душ";
        return last==1?"душа":last>=2&&last<=4?"души":"душ";
    }
    private float shift(float alpha){return reduced?0:(1-ease(alpha))*100;}
    private float countProgress(int i){
        return reduced?1:ease(MathUtils.clamp((time-start(i)-ROW_IN*.6f)/COUNT,0,1));
    }
    /** Bottom row first, the leader last. */
    private float start(int i){return .9f+STAGGER*(rows.size()-1-i);}
    private float appear(int i){return MathUtils.clamp((time-start(i))/ROW_IN,0,1);}
    private static float ease(float t){float u=1-t;return 1-u*u*u;}

    @Override public void hide(){Gdx.input.setInputProcessor(null);}
    @Override public void dispose(){if(room!=null)room.dispose();batch.dispose();shapes.dispose();title.dispose();name.dispose();number.dispose();small.dispose();for(var t:portraits.values())t.dispose();}
}
