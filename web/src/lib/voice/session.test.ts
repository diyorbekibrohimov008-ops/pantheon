import { describe, it, expect, vi } from 'vitest';
import { computeRms, resampleTo16k, VoiceSession } from './session';

function makeFakeStream(): MediaStream {
  const track = { stop: vi.fn() } as unknown as MediaStreamTrack;
  return { getTracks: () => [track] } as unknown as MediaStream;
}

describe('VoiceSession', () => {
  it('emits error event and returns to idle when microphone permission is denied', async () => {
    const states: string[] = [];
    const errors: string[] = [];

    const session = new VoiceSession({
      requestMic: async () => {
        throw new Error('NotAllowedError: Permission denied');
      },
      transcribe: async () => '',
      speak: async () => {},
    });

    session.on('state', (s) => states.push(s));
    session.on('error', (e) => errors.push(e));

    await session.start();

    expect(errors.length).toBe(1);
    expect(errors[0]).toMatch(/permission|microphone/i);
    expect(session.state).toBe('idle');
    expect(states[states.length - 1]).toBe('idle');
  });

  it('resamples 48 kHz audio cleanly to 16 kHz and computes RMS amplitude', () => {
    const src = new Float32Array(4800);
    for (let i = 0; i < src.length; i++) src[i] = 0.5;
    const out = resampleTo16k(src, 48000);
    expect(out.length).toBe(1600);
    expect(Math.abs(out[0] - 0.5)).toBeLessThan(0.01);
    expect(Math.abs(computeRms(out) - 0.5)).toBeLessThan(0.01);
    expect(computeRms(new Float32Array(0))).toBe(0);
  });

  it('emits mode change when hands-free capture fails and supports live setMode switching', async () => {
    const modes: string[] = [];
    const stopped = vi.fn();
    let failHandsFree = true;

    const session = new VoiceSession({
      requestMic: async () => makeFakeStream(),
      transcribe: async () => 'Hello Seneca',
      speak: async () => {},
      startHandsFreeCapture: async () => {
        if (failHandsFree) throw new Error('AudioContext unavailable');
        return stopped;
      },
    });

    session.on('mode', (m) => modes.push(m));
    await session.start();

    expect(session.mode).toBe('ptt');
    expect(modes).toContain('ptt');
    expect(session.state).toBe('listening');

    // Switch back to hands-free cleanly when available
    failHandsFree = false;
    await session.setMode('handsfree');
    expect(session.mode).toBe('handsfree');
    expect(modes[modes.length - 1]).toBe('handsfree');

    // Switch to ptt tears down hands-free capture
    await session.setMode('ptt');
    expect(stopped).toHaveBeenCalledTimes(1);
    session.stop();
    expect(session.state).toBe('idle');
  });

  it('transcribes captured hands-free speech and emits transcript event', async () => {
    const captured: { onEnd?: (pcm: Float32Array) => void } = {};
    const transcripts: string[] = [];

    const session = new VoiceSession({
      requestMic: async () => makeFakeStream(),
      transcribe: async () => 'What is courage?',
      speak: async () => {},
      startHandsFreeCapture: async (_stream, handlers) => {
        captured.onEnd = handlers.onSpeechEnd;
        return () => {};
      },
    });

    session.on('transcript', (t) => transcripts.push(t));
    await session.start();
    expect(session.state).toBe('listening');

    captured.onEnd?.(new Float32Array(4800));
    await new Promise((r) => setTimeout(r, 15));

    expect(transcripts).toEqual(['What is courage?']);
    expect(session.state).toBe('thinking');
    session.stop();
  });
});
