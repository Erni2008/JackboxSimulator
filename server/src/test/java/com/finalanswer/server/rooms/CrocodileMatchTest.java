package com.finalanswer.server.rooms;

import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class CrocodileMatchTest {
    private final List<CrocodileMatch.Seat> seats=List.of(
        new CrocodileMatch.Seat("a","A","ghost"),new CrocodileMatch.Seat("b","B","zombie"),
        new CrocodileMatch.Seat("c","C","dracula"));
    private final CrocodileMatch game=new CrocodileMatch(seats,new Random(){
        @Override public int nextInt(int bound){return bound-1;}
    },0);
    @Test void turnOrderAndElimination(){
        assertFalse(game.view().containsKey("trap"));
        assertThrows(RoomService.Failure.class,()->game.press("b",0,3,3000));
        assertThrows(RoomService.Failure.class,()->game.press("a",0,0,500));
        game.press("a",0,0,3000);
        assertThrows(RoomService.Failure.class,()->game.press("b",1,7,6400));
        assertThrows(RoomService.Failure.class,()->game.press("b",1,0,7000));
        assertThrows(RoomService.Failure.class,()->game.press("b",0,7,7000));
        game.press("b",1,7,7000);
        assertEquals(List.of("a","c"),game.view().get("alive"));
        assertEquals(List.of(),game.view().get("used"));
        assertTrue(game.results().isEmpty());
        game.press("c",2,7,12500);
        assertEquals(Map.of("a",300,"b",150,"c",200),game.results());
        assertFalse(game.tick(100000));
        assertThrows(RoomService.Failure.class,()->game.press("a",3,1,12000));
    }
    @Test void autoTurnAndLastTooth(){
        for(int i=0;i<7;i++)game.press(seats.get(i%3).id(),i,i,4000L*(i+1));
        assertFalse(game.tick(56599));
        assertTrue(game.tick(56600));
        assertEquals("c",game.view().get("turn"));
        assertEquals(2,game.view().get("round"));
        assertFalse(game.tick(56600));
    }
}
