#!/usr/bin/env python3
"""RARE MINDS: WORLD load test with real game actions (no audio, no window).

Per room: the host creates the room over HTTP, 7 players join over HTTP, everyone opens a WebSocket and authenticates,
the host starts a WORLD match. For each question every player reads (1-4 s), types an answer one character at a time
(~5 characters/s), sends a draft at most every 380 ms like the real phone, asks /suggest after every keystroke with
the phone's 60 ms debounce, then locks in (70 % a valid answer of the question, 30 % a wrong one). After
--questions questions the host ends the match and everyone disconnects.

Measured on the client: room create / join / WS connect times, /suggest latency, answer lock in acknowledgement
latency (send -> the server's reply carrying the same requestId), errors, unexpected disconnects. On the server
(--pid): CPU % and RSS sampled every second with ps.

  python3 tools/load/world_load.py --url http://127.0.0.1:18341 --players 100 --questions 2 --pid <server pid>
"""
import argparse, asyncio, gzip, json, os, random, statistics, subprocess, time, sys
import aiohttp

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
BANK = json.load(gzip.open(os.path.join(ROOT, 'server/src/main/resources/rarity/bank.json.gz'), 'rt', encoding='utf-8'))
ENT = {e[0]: e for e in BANK['entities']}
QS = {q['id']: q for q in BANK['questions']}
WRONG = ['qwerty', 'asdfgh', 'помидорка', 'zzzz', 'нечто', 'lorem']


def pct(xs, p):
    if not xs: return None
    xs = sorted(xs); return round(xs[min(len(xs) - 1, int(len(xs) * p))] * 1000, 1)


class Stats:
    def __init__(self):
        self.lat = {k: [] for k in ('create', 'join', 'connect', 'suggest', 'submit')}
        self.err = {}; self.disconnects = 0; self.requests = 0; self.bytes_in = 0; self.started = time.time()
    def e(self, k): self.err[k] = self.err.get(k, 0) + 1


async def room(sess, a, st, idx, ws_url):
    t = time.time()
    async with sess.post(a.url + '/rooms', data={'name': f'LOAD {idx}', 'maxPlayers': '8'}) as r:
        st.requests += 1
        if r.status != 201: st.e(f'create {r.status}'); return
        host = await r.json()
    st.lat['create'].append(time.time() - t)
    code = host['code']; players = []
    for i in range(7):
        t = time.time()
        async with sess.post(f'{a.url}/rooms/{code}/join', data={'name': f'P{idx}_{i}'}) as r:
            st.requests += 1
            if r.status != 200: st.e(f'join {r.status}'); continue
            players.append((await r.json())['token'])
        st.lat['join'].append(time.time() - t)
    done = asyncio.Event()
    pending = {}; mine = {}   # mine: seat -> time the answer was sent, until the server shows it as locked

    async def client(token, is_host, seat):
        t = time.time()
        try:
            async with sess.ws_connect(ws_url, max_msg_size=8_000_000, heartbeat=20) as ws:
                st.lat['connect'].append(time.time() - t)
                await ws.send_str(json.dumps({'type': 'AUTH', 'requestId': 'auth', 'payload': {'roomCode': code, 'token': token}}))
                started = False; seen = 0
                async for msg in ws:
                    if msg.type != aiohttp.WSMsgType.TEXT: break
                    st.bytes_in += len(msg.data)
                    ev = json.loads(msg.data); rid = ev.get('requestId'); p = ev.get('payload') or {}
                    if rid in pending: st.lat['submit'].append(time.time() - pending.pop(rid))
                    me = ((p.get('rareMinds') or {}).get('me') or {})
                    if seat in mine and me.get('submitted'): st.lat['submit'].append(time.time() - mine.pop(seat))
                    if ev.get('type', '').endswith('REJECTED') or ev.get('type') == 'ERROR': st.e(ev.get('type') + ':' + str(p.get('code')))
                    if is_host and not started and 'lobbyId' in p and len([m for m in (p.get('players') or []) if not m.get('host') and m.get('connectionStatus') != 'OFFLINE']) >= len(players):
                        started = True
                        await ws.send_str(json.dumps({'type': 'START_RARE_MINDS', 'requestId': 'start', 'payload': {'roomCode': code, 'sessionId': p['lobbyId'], 'edition': 'WORLD'}}))
                    s = p.get('rareMinds')
                    if not s: continue
                    if s['phase'] == 'QUESTION_ACTIVE' and s['question'] != seen:
                        seen = s['question']
                        if seen > a.questions:
                            if is_host:
                                await ws.send_str(json.dumps({'type': 'END_RARE_MINDS', 'requestId': 'end', 'payload': {'roomCode': code, 'sessionId': s['sessionId']}}))
                            done.set()
                        elif not is_host:
                            asyncio.create_task(play(ws, s, seat))
                    if done.is_set(): break
        except Exception as ex:
            st.e('ws ' + type(ex).__name__); st.disconnects += 1

    async def play(ws, s, seat):
        q = QS.get(s['questionId'])
        lang = random.choice(['ru', 'en'])
        if q and random.random() < .7:
            e = ENT.get(random.choice(q['answers'])[0])
            text = (e[2] if lang == 'ru' else e[1]) or e[1] or e[2]
        else:
            text = random.choice(WRONG)
        await asyncio.sleep(random.uniform(1, 4))
        cur = ''; last_draft = 0
        for ch in text[:24]:
            cur += ch
            now = time.time()
            if now - last_draft >= .38:
                last_draft = now
                await ws.send_str(json.dumps({'type': 'RM_DRAFT', 'requestId': os.urandom(4).hex(), 'payload': {'roomCode': code, 'sessionId': s['sessionId'], 'question': s['question'], 'text': cur, 'risk': False}}))
            asyncio.create_task(suggest(cur, lang))
            await asyncio.sleep(random.uniform(.15, .25))
        rid = os.urandom(6).hex(); mine[seat] = time.time()
        await ws.send_str(json.dumps({'type': 'RM_SUBMIT', 'requestId': rid, 'payload': {'roomCode': code, 'sessionId': s['sessionId'], 'question': s['question'], 'text': text, 'risk': False}}))

    async def suggest(text, lang):
        await asyncio.sleep(.06)
        t = time.time()
        try:
            async with sess.get(a.url + '/suggest', params={'q': text, 'lang': lang}) as r:
                st.requests += 1
                body = await r.read(); st.bytes_in += len(body)
                if r.status != 200: st.e(f'suggest {r.status}'); return
            st.lat['suggest'].append(time.time() - t)
        except Exception as ex:
            st.e('suggest ' + type(ex).__name__)

    await asyncio.gather(client(host['token'], True, -1), *(client(tok, False, i) for i, tok in enumerate(players)))


async def sample(pid, out, stop):
    while not stop.is_set():
        try:
            r = subprocess.run(['ps', '-o', '%cpu=,rss=', '-p', str(pid)], capture_output=True, text=True).stdout.split()
            out.append((float(r[0]), int(r[1]) / 1024))
        except Exception:
            pass
        await asyncio.sleep(1)


async def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--url', default='http://127.0.0.1:18341'); ap.add_argument('--players', type=int, default=10)
    ap.add_argument('--questions', type=int, default=2); ap.add_argument('--pid', type=int); ap.add_argument('--out')
    ap.add_argument('--ramp', type=float, default=10, help='seconds over which rooms are created')
    a = ap.parse_args()
    rooms = max(1, (a.players + 6) // 7)
    st = Stats(); samples = []; stop = asyncio.Event()
    conn = aiohttp.TCPConnector(limit=0, limit_per_host=0)
    async with aiohttp.ClientSession(connector=conn, timeout=aiohttp.ClientTimeout(total=120)) as sess:
        sam = asyncio.create_task(sample(a.pid, samples, stop)) if a.pid else None
        ws_url = a.url.replace('http', 'ws', 1) + '/ws'
        tasks = []
        for i in range(rooms):
            tasks.append(asyncio.create_task(room(sess, a, st, i, ws_url)))
            await asyncio.sleep(a.ramp / rooms)
        await asyncio.wait_for(asyncio.gather(*tasks), timeout=60 + a.questions * 40 + a.ramp)
        stop.set()
        if sam: await sam
    dur = time.time() - st.started
    res = {'players': rooms * 7, 'rooms': rooms, 'questions': a.questions, 'seconds': round(dur, 1),
           'requests_http': st.requests, 'http_rps': round(st.requests / dur, 1), 'MB_in': round(st.bytes_in / 1e6, 2),
           'errors': st.err, 'disconnects': st.disconnects,
           'latency_ms': {k: {'n': len(v), 'p50': pct(v, .5), 'p95': pct(v, .95), 'p99': pct(v, .99)} for k, v in st.lat.items()}}
    if samples:
        cpu = [c for c, _ in samples]; rss = [m for _, m in samples]
        res['server'] = {'cpu_avg_pct': round(statistics.mean(cpu), 1), 'cpu_max_pct': round(max(cpu), 1), 'rss_max_MB': round(max(rss)), 'rss_end_MB': round(rss[-1])}
    print(json.dumps(res, ensure_ascii=False))
    if a.out:
        with open(a.out, 'a') as f: f.write(json.dumps(res, ensure_ascii=False) + '\n')


if __name__ == '__main__':
    asyncio.run(main())
