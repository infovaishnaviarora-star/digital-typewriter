'use client'

import Image from 'next/image'
import { useEffect, useRef, useCallback, useState } from 'react'

/*
  Physics constants
  ─────────────────
  CHAR_WIDTH   — px the carriage shifts left per character typed
  LINE_HEIGHT  — px the text block shifts up per Enter / auto-return
  MAX_CHARS    — characters per line before auto carriage-return fires

  Geometry (both images rendered at the same display width W)
  ───────────────────────────────────────────────────────────
  The TYPING WINDOW is the overflow:hidden container, width = W.
  The CARRIAGE starts shifted right by (50% − 17%) = 33% of W so
  the paper's left writing edge sits exactly at the window centre.
  The fixed typehead is the window's horizontal mid-point.

  As characters are typed the carriage moves left:
    translateX = calc(33% − lineLength × CHAR_WIDTH px)

  On Enter (or auto-return) lineLength resets → carriage snaps back.
  The text block shifts up by LINE_HEIGHT, revealing the next line
  under the typehead.
*/
const CHAR_WIDTH  = 11
const LINE_HEIGHT = 28
const MAX_CHARS   = 38

export default function Typewriter() {
  const [text,       setText]       = useState('')
  const [lineLength, setLineLength] = useState(0)
  const [lineCount,  setLineCount]  = useState(0)

  // Refs mirror state so event handlers always read current values.
  const lineLengthRef = useRef(0)
  const lineCountRef  = useRef(0)

  const syncLineLength = (n: number) => { lineLengthRef.current = n; setLineLength(n) }
  const syncLineCount  = (n: number) => { lineCountRef.current  = n; setLineCount(n)  }

  const audioCtxRef = useRef<AudioContext | null>(null)

  /* ─── audio ──────────────────────────────────────────────── */
  const getCtx = () => {
    if (!audioCtxRef.current) audioCtxRef.current = new AudioContext()
    return audioCtxRef.current
  }

  const playClick = useCallback(() => {
    const ctx = getCtx()
    const len = ctx.sampleRate * 0.04
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const d   = buf.getChannelData(0)
    for (let i = 0; i < len; i++)
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 8)
    const src = ctx.createBufferSource(); src.buffer = buf
    const f   = ctx.createBiquadFilter()
    f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.8
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.6, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04)
    src.connect(f); f.connect(g); g.connect(ctx.destination); src.start()
  }, [])

  const playDing = useCallback(() => {
    const ctx = getCtx()
    const osc = ctx.createOscillator(); osc.type = 'sine'
    osc.frequency.setValueAtTime(1318, ctx.currentTime)
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.3)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.4, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5)
    osc.connect(g); g.connect(ctx.destination); osc.start(); osc.stop(ctx.currentTime + 0.5)

    const len  = ctx.sampleRate * 0.06
    const buf  = ctx.createBuffer(1, len, ctx.sampleRate)
    const d    = buf.getChannelData(0)
    for (let i = 0; i < len; i++)
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 5)
    const src2 = ctx.createBufferSource(); src2.buffer = buf
    const g2   = ctx.createGain()
    g2.gain.setValueAtTime(0.3, ctx.currentTime + 0.05)
    g2.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12)
    src2.connect(g2); g2.connect(ctx.destination); src2.start(ctx.currentTime + 0.05)
  }, [])

  /* ─── keyboard ───────────────────────────────────────────── */
  useEffect(() => {
    const carriageReturn = (prependNewline: boolean, char = '') => {
      playDing()
      setText(prev => prev + (prependNewline ? '\n' : '') + char)
      syncLineLength(char ? 1 : 0)
      syncLineCount(lineCountRef.current + 1)
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return

      if (e.key === 'Enter') {
        e.preventDefault()
        carriageReturn(true)
        return
      }

      if (e.key === 'Backspace') {
        e.preventDefault()
        playClick()
        setText(prev => {
          if (!prev.length) return prev
          const next = prev.slice(0, -1)
          if (prev[prev.length - 1] === '\n') {
            const prevLineLen = next.split('\n').pop()?.length ?? 0
            syncLineLength(prevLineLen)
            syncLineCount(Math.max(0, lineCountRef.current - 1))
          } else {
            syncLineLength(Math.max(0, lineLengthRef.current - 1))
          }
          return next
        })
        return
      }

      if (e.key.length === 1) {
        e.preventDefault()
        playClick()
        if (lineLengthRef.current >= MAX_CHARS) {
          carriageReturn(true, e.key)
        } else {
          setText(prev => prev + e.key)
          syncLineLength(lineLengthRef.current + 1)
        }
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [playClick, playDing])

  /* ─── ui ─────────────────────────────────────────────────── */
  return (
    <div
      className="relative w-full flex flex-col items-center justify-center overflow-hidden"
      style={{ height: '100vh', background: '#ffffff' }}
    >

      {/*
        ┌─ TYPING WINDOW ──────────────────────────────────────┐
        │  width matches the base image exactly                 │
        │  The carriage slides left/right INSIDE this box       │
        └──────────────────────────────────────────────────────┘
      */}
      <div
        id="typing-window"
        style={{
          width: 'min(700px, 72vh)',
          position: 'relative',
          flexShrink: 0,
          zIndex: 10,
        }}
      >
        {/*
          ┌─ CARRIAGE ─────────────────────────────────────────┐
          │  translateX = calc(33% − lineLength × CHAR_WIDTH)  │
          │  33% = 50%(window centre) − 17%(paper left in img) │
          │  Places paper's left edge at centre on char 0.     │
          └─────────────────────────────────────────────────────┘
        */}
        <div
          id="carriage"
          style={{
            transform: `translateX(calc(33% - 68px - ${lineLength * CHAR_WIDTH}px))`,
            transition: 'transform 0.07s linear',
            position: 'relative',
            width: '100%',
            aspectRatio: '1224 / 1098',
          }}
        >
          <Image
            src="/machine-top.png"
            alt="Carriage"
            fill
            priority
            style={{ objectFit: 'fill' }}
            sizes="700px"
          />

          {/*
            ┌─ PAPER ZONE ───────────────────────────────────────┐
            │  Clipped to the white paper area in the image.     │
            │  left: 19%  width: 48%  top: 3%  height: 58%      │
            └─────────────────────────────────────────────────────┘
          */}
          <div
            id="paper-zone"
            style={{
              position:       'absolute',
              left:           '33%',
              width:          '48%',
              top:            '3%',
              height:         '58%',
              display:        'flex',
              flexDirection:  'column',
              justifyContent: 'flex-end',
            }}
          >
            <div
              id="text-block"
              style={{
                transform:  `translateY(${-lineCount * LINE_HEIGHT}px)`,
                transition: 'transform 0.28s ease-in-out',
                fontFamily: "'Special Elite', 'Courier New', monospace",
                fontSize:   'clamp(0.72rem, 1.3vw, 0.92rem)',
                lineHeight: `${LINE_HEIGHT}px`,
                letterSpacing: '0.04em',
                color:      '#1c1408',
                whiteSpace: 'pre-wrap',
                userSelect: 'none',
              }}
            >
              {text}
              <span
                style={{
                  display:       'inline-block',
                  width:         2,
                  height:        '1em',
                  background:    '#1c1408',
                  verticalAlign: 'text-bottom',
                  animation:     'blink 1s step-start infinite',
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* BASE — keyboard body, sits IN FRONT of the typing window */}
      <div
        id="base"
        style={{
          position:    'relative',
          flexShrink:  0,
          zIndex:      20,
          width:       'min(700px, 72vh)',
          aspectRatio: '1097 / 536',
          marginTop:   'min(-96px, -13.7vh)',
        }}
      >
        <Image
          src="/machine-bottom.png"
          alt="Typewriter base"
          fill
          style={{ objectFit: 'fill' }}
          sizes="700px"
        />
      </div>

      <style>{`
        @keyframes blink {
          0%, 100% { opacity: 1; }
          50%       { opacity: 0; }
        }
      `}</style>
    </div>
  )
}
