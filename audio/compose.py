"""Render original instrumental demos using Python 3, NumPy and FFmpeg."""
from functools import lru_cache
from pathlib import Path
import subprocess
import numpy as np

SR = 32000
tau = 2*np.pi
sin, exp = np.sin, np.exp


@lru_cache(None)
def voice(kind, midi, length):
    t = np.arange(int(SR*length))/SR
    p = tau*440*2**((midi-69)/12)*t
    if kind == 'keys':
        p += .05*sin(t*24)
        y = (sin(p + .4*exp(-7*t)*sin(2*p)) + .22*sin(2.001*p)
             + .09*sin(3.01*p)*exp(-4*t))*exp(-1.6*t)
    elif kind == 'bells':
        y = (sin(p) + .48*sin(2.001*p)*exp(-3*t)
             + .23*sin(4.01*p)*exp(-6*t))*exp(-1.4*t)
    elif kind == 'pluck':
        y = sum(sin(i*p)*exp(-3*i*t)/i for i in range(1, 7))
    elif kind == 'pad':
        y = (.42*sin(p) + .35*sin(p*1.003) + .35*sin(p*.997)
             + .16*sin(2.002*p))*(1-exp(-2.4*t))
    else:
        y = (sin(p) + .24*sin(2*p) + .11*sin(3*p))*exp(-.82*t)
    release = .95 if kind == 'pad' else .13
    return y*np.minimum(1, t/.008)*np.minimum(1, (length-t)/release)


def drums(kind, rng):
    t = np.arange(int(.55*SR))/SR
    n = rng.standard_normal(len(t))
    bright = np.diff(n, prepend=0)
    if kind == 'kick':
        return sin(tau*(51*t + 2.3*(1-exp(-56*t))))*exp(-10*t)
    if kind == 'rim':
        return (n*.43 + .68*sin(t*1190)*exp(-20*t))*exp(-19*t)
    return bright*exp(-t*(18 if kind == 'open' else 65))


def compose(number, bpm, bars):
    rng = np.random.default_rng(111+number)
    beat = 60/bpm
    size = round((4*bars*beat+3)*SR)
    wet, dry = np.zeros((2, size, 2))
    house = number == 2
    dream = number == 3

    def play(at, sound, amp, pan=0, bus=wet):
        start = round(at*beat*SR)
        part = bus[start:start+len(sound)]
        part += sound[:len(part), None]*(amp*np.sqrt([1-pan, 1+pan]))

    def note(at, kind, pitch, length, amp, pan=0):
        play(at, voice(kind, pitch, length*beat), amp, pan,
             dry if kind == 'bass' else wet)

    def hit(at, kind, amp):
        play(at, drums(kind, rng), amp, rng.uniform(-.16, .16), dry)

    # Root followed by upper chord voicings, in MIDI pitches
    warm = [(41,57,60,64,67), (40,55,59,62,67), (38,53,57,60,64),
            (43,53,57,60,62), (41,57,60,64,67), (40,56,59,62,64),
            (33,55,59,60,64), (36,55,60,62,64)]
    dance = [(38,57,61,64,66), (45,57,61,64,71),
             (42,57,61,64,68), (40,56,59,64,66)]
    clouds = [(34,53,57,60,62), (41,53,57,60,64),
              (38,53,57,60,65), (36,55,58,62,65)]
    melody = [(76,74,72,69), (71,67,64,67), (69,72,76,77), (74,72,69,67),
              (76,79,81,79), (76,74,71,68), (69,72,76,79), (76,72,67,64)]

    for b in range(bars):
        at = 4*b
        root, *ch = (dance[b%4] if house else clouds[b//2%4] if dream else warm[b%8])
        if dream:
            if b%2 == 0:
                for j, key in enumerate([root, root+12]+ch):
                    note(at+j*.11, 'pad', key, 10, .116, (-1)**j*.58)
            pattern = [0,1,3,2,1] if b%2 == 0 else [3,2,1,0,2]
            for j, ix in enumerate(pattern[:3 if b < 4 or b >= 14 else 5]):
                note(at+[0,.75,1.5,2.5,3.5][j], 'bells', ch[ix]+12,
                     3.9, .105-j*.012, rng.uniform(-.76,.76))
            if 4 <= b < 14:
                note(at+.5, 'pad', ch[3-b%3]+12, 5, .14, .26)
            continue

        if house:
            for j, key in enumerate(ch):
                note(at, 'pad', key, 4.8, .067, (-1)**j*.65)
            for j, ix in enumerate([0,2,1,3,2,1,3,2]):
                note(at+.5*j, 'pluck', ch[ix]+(12 if j%3==1 else 0),
                     1, .103, (-1)**j*.4)
            if 4 <= b < 16 or 18 <= b < 23:
                for t, ix in zip([0,.75,1.5,2.5,3], [2,3,2,1,b%3]):
                    note(at+t, 'bells', ch[ix]+12, 1.4, .13)
            for j in range(4):
                note(at+j+.45, 'bass', root-(12 if root>42 else 0), .57, .28)
                if b not in (16,17,23):
                    hit(at+j, 'kick', .49)
                    hit(at+j+.5, 'open', .044)
                    if j%2:
                        hit(at+j, 'rim', .21)
                    if 8 <= b < 16 or b>=18:
                        hit(at+j+.75, 'hat', .035)
        else:
            for t, amp in [(0,.119), (1.59,.069), (3.09,.056)]:
                for j, key in enumerate(ch):
                    note(at+t+j*.019, 'keys', key, 2.45 if t==0 else 1.2,
                         amp, (-1)**j*.36)
            for t, key, length in [(0,root,1.65), (1.8,root+12,.55), (2.6,root,1.35)]:
                note(at+t, 'bass', key, length, .243)
            for j, key in enumerate(melody[b%8]):
                if b%4 == 3 and j>=2:
                    break
                note(at+[.56,1.33,1.6,2.55][j], 'keys', key, 1.73, .166, .12)
                if 8<=b<14:
                    note(at+[.56,1.33,1.6,2.55][j], 'bells', key+12, 1.7, .037, -.51)
            if 2<=b<15:
                for t in [0,1.82 if b%2 else 2.55]:
                    hit(at+t, 'kick', .398)
                for t in [1.03,3.03]:
                    hit(at+t, 'rim', .199)
                for j in range(8):
                    hit(at+j*.5+.064*(j%2), 'hat', rng.uniform(.028,.059))

    for delay, decay in [(beat*.75,.215), (beat*1.5,.105), (.043,.106), (.077,.12), (.115,.087)]:
        k = round(delay*SR)
        wet[k:] += wet[:-k,::-1]*decay
    mix = np.tanh(1.45*(wet+dry))
    mix[-3*SR:] *= np.linspace(1,0,3*SR)[:,None]
    mix *= .87/np.max(np.abs(mix))
    dest = Path(__file__).with_name(f'{number}.mp3')
    subprocess.run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ar',str(SR),
                    '-ac','2','-i','-','-codec:a','libmp3lame','-b:a','160k',str(dest)],
                   input=mix.astype('<f4').tobytes(), check=True)
    print(dest, size/SR, flush=True)
    voice.cache_clear()


if __name__ == '__main__':
    compose(1, 76, 16)
    compose(2, 112, 24)
    compose(3, 66, 16)
