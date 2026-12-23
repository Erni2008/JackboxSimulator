package com.finalanswer.server.rooms;

import java.util.*;
import java.util.random.RandomGenerator;

/** Called under RoomService's lock. Only view(), never this object, goes on the wire. */
final class CrocodileMatch {
    record Seat(String id, String name, String characterId) {}
    private final RandomGenerator random;
    private final List<Seat> seats;
    private final List<String> alive = new ArrayList<>();
    private final List<Integer> used = new ArrayList<>();
    private final Map<String,Integer> points=new LinkedHashMap<>();
    private int index, trap, round=1, sequence;
    private long ready, deadline;
    private Map<String,Object> move=Map.of();

    CrocodileMatch(List<Seat> seats, RandomGenerator random, long now) {
        if(seats.size()<2) throw new RoomService.Failure(409,"NEED_TWO_PLAYERS");
        this.seats=List.copyOf(seats);
        this.random=random;
        for(var seat:seats) alive.add(seat.id());
        trap=random.nextInt(8);
        ready=now+3000;
        deadline=ready+25000;
    }
    private String current(){return alive.get(index);}
    void press(String player, int expected, int tooth, long now) {
        if(alive.size()<2 || sequence!=expected || !current().equals(player) || now<ready || now>=deadline
                || tooth<0 || tooth>=8 || used.contains(tooth))
            throw new RoomService.Failure(409,"INVALID_CROC_MOVE");
        apply(tooth,now,false);
    }
    boolean tick(long now){
        if(alive.size()<2 || now<deadline) return false;
        int n=random.nextInt(8-used.size());
        for(int i=0;i<8;i++) if(!used.contains(i)&&n--==0){apply(i,now,true);break;}
        return true;
    }
    private void apply(int tooth,long now,boolean automatic){
        boolean bite=tooth==trap;
        move=Map.of("actor",current(),"tooth",tooth,"bite",bite,"at",now,
                "before",List.copyOf(used),"round",round,"automatic",automatic);
        if(bite){
            points.put(current(),ModeScoring.place(alive.size()));
            alive.remove(index);
            if(alive.size()==1)points.put(alive.getFirst(),ModeScoring.FIRST);
            used.clear();
            if(alive.size()>1){round++;trap=random.nextInt(8);}
        }else{
            used.add(tooth);
            index++;
        }
        index%=alive.size();
        sequence++;
        // Reserve time for the reach or fall and the carriage journey before starting the clock.
        ready=now+(bite?5150:3600);
        deadline=ready+25000;
    }
    Map<String,Integer> results(){return alive.size()==1?Map.copyOf(points):Map.of();}
    Map<String,Object> view(){
        return Map.of("seats",seats,"alive",List.copyOf(alive),"turn",current(),"used",List.copyOf(used),
                "points",results(),"round",round,"seq",sequence,"move",move,"ready",ready,"deadline",deadline);
    }
}
