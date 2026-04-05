'use client'

import Image from 'next/image'
import { useEffect, useRef, useCallback, useState } from 'react'

/*
  Layer order (back → front)
  ──────────────────────────
  z=10  Paper.png        — paper sheet, moves left+up as you type
  z=20  carraige.png     — roller assembly, moves left with paper
  z=30  machine-bottom   — keyboard body, static, always in front

  Sliding wrapper
  ───────────────
  Paper and carriage share one wrapper div.
  wrapper.translateX = −lineLength × CHAR_WIDTH   (carriage-return)

  Inside the wrapper the Paper div has its own translateY:
  paper.translateY = −lineCount × LINE_HEIGHT      (paper feed)

  The text block is positioned at a fixed spot on the paper near the
  bottom of its visible area. As the paper feeds up, the text goes with
  it. The current line always sits at CARRIAGE_LINE_Y on screen.

  Typing-head geometry
  ────────────────────
  TYPING_HEAD_X = fixed screen X where characters appear.
  WRAPPER_INIT_LEFT = TYPING_HEAD_X − PAPER_LEFT_MARGIN
  At lineLength=0 the paper's left writing margin is at TYPING_HEAD_X.
  Each keypress moves the wrapper −CHAR_WIDTH px so the next character
  lands at TYPING_HEAD_X again.
*/

const CHAR_WIDTH  = 11    // px wrapper shifts left per character
const LINE_HEIGHT = 26    // px paper shifts up per line
const MAX_CHARS   = 36    // chars before auto carriage-return

// ── Image natural sizes ──────────────────────────────────────────────────
// machine-bottom : 492 × 301
// carraige       : 1224 × 298
// Paper          : 890 × 1258

// ── Rendered sizes ───────────────────────────────────────────────────────
const MACHINE_W   = 500
const MACHINE_H   = Math.round(301  / 492  * MACHINE_W)   // 306

const CARRIAGE_W  = 612
const CARRIAGE_H  = Math.round(298  / 1224 * CARRIAGE_W)  // 149

const PAPER_W     = 334
const PAPER_H     = Math.round(1258 / 890  * PAPER_W)     // 325

// ── Container ────────────────────────────────────────────────────────────
const CONTAINER_W = 640
const CONTAINER_H = 700

// ── Vertical anchors (px from container top) ─────────────────────────────
// Keyboard sits at the bottom of the container.
const MACHINE_TOP  = CONTAINER_H - MACHINE_H              // 394
// Carriage overlaps the keyboard top edge slightly.
const CARRIAGE_TOP = MACHINE_TOP - CARRIAGE_H + 12        // 257
// The line where characters appear — just above the roller.
const CARRIAGE_LINE_Y = CARRIAGE_TOP - 8                  // 249

// ── Paper feed geometry ──────────────────────────────────────────────────
// We want: paper_top_init + TEXT_Y_ON_PAPER == CARRIAGE_LINE_Y
const PAPER_BOTTOM_MARGIN = 35
const TEXT_Y_ON_PAPER     = PAPER_H - PAPER_BOTTOM_MARGIN - LINE_HEIGHT  // near paper bottom
const PAPER_TOP_INIT      = CARRIAGE_LINE_Y - TEXT_Y_ON_PAPER             // may be negative

// ── Horizontal anchors ───────────────────────────────────────────────────
const TYPING_HEAD_X          = Math.round(CONTAINER_W / 2)
const PAPER_LEFT_MARGIN      = Math.round(PAPER_W * 0.075)
const WRAPPER_INIT_LEFT      = TYPING_HEAD_X - PAPER_LEFT_MARGIN
// Carriage centred over the paper horizontally.
const CARRIAGE_IN_WRAPPER_X  = Math.round((PAPER_W - CARRIAGE_W) / 2)    // negative
// Keyboard centred in container.
const MACHINE_LEFT           = Math.round((CONTAINER_W - MACHINE_W) / 2)

export default function TypewriterV2() {
  const [text,       setText]       = useState('')
  const [lineLength, setLineLength] = useState(0)
  const [lineCount,  setLineCount]  = useState(0)

  const lineLengthRef = useRef(0)
  const lineCountRef  = useRef(0)

  const syncLineLength = (n: number) => { lineLengthRef.current = n; setLineLength(n) }
  const syncLineCount  = (n: number) => { lineCountRef.current  = n; setLineCount(n)  }

  const audioCtxRef = useRef<AudioContext | null>(null)
  const getCtx = () => {
    if (!audioCtxRef.current) audioCtxRef.current = new AudioContext()
    return audioCtxRef.current
  }

  /* ─── audio ──────────────────────────────────────────────────────── */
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

  /* ─── keyboard ───────────────────────────────────────────────────── */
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

  /* ─── ui ─────────────────────────────────────────────────────────── */
  return (
    <div
      style={{
        width:           '100vw',
        height:          '100vh',
        display:         'flex',
        alignItems:      'end',
        justifyContent:  'center',
        background:      '#ffffff',
        overflow:        'hidden',
      }}
    >
      {/* ── Fixed-size stage ────────────────────────────────────── */}
      <div
        style={{
          position:   'relative',
          width:      CONTAINER_W,
          height:     CONTAINER_H,
          
          flexShrink: 0,
        }}
      >

        {/* ── Sliding wrapper: paper + carriage move together ───── */}
        <div
          style={{
            position:   'absolute',
            top:        12,
            left:       WRAPPER_INIT_LEFT,
            width:      PAPER_W,
            height:     CONTAINER_H,
            transform:  `translateX(${-lineLength * CHAR_WIDTH}px)`,
            transition: 'transform 0.07s linear',
            zIndex:     20
          }}
        >
          {/* Layer 1 (backmost): Paper + text — also feeds upward */}
          <div
            style={{
              position:   'absolute',
              top:        PAPER_TOP_INIT,
              left:       50,
              width:      PAPER_W,
              height:     PAPER_H,
              display:    'flex',
              alignItems: 'stretch',
              flexDirection: 'column',
              justifyContent: 'flex-end',
              zIndex:     10,
            }}
          >
            <Image
              src="/Paper.png"
              alt="Paper"
              fill
              priority
              style={{ objectFit: 'fill' }}
              sizes={`${PAPER_W}px`}
            />

            {/* Text fixed at the typing-line position on the paper */}
            <div
              style={{
                position:      'absolute',
                top:            388, //TEXT_Y_ON_PAPER,
                left:           PAPER_LEFT_MARGIN,
                right:          Math.round(PAPER_W * 0.10),
                fontFamily:     "'Special Elite', 'Courier New', monospace",
                fontSize:       '14px',
                lineHeight:     `${LINE_HEIGHT}px`,
                letterSpacing:  '0.04em',
                color:          '#1c1408',
                whiteSpace:     'pre',
                userSelect:     'none',
                transform:  `translateY(${-lineCount * LINE_HEIGHT}px)`,
                transition: 'transform 0.28s ease-in-out',
              }}
            >
              {text}
              <span
                style={{
                  display:       'inline-block',
                  width:          2,
                  height:        '1em',
                  background:    '#1c1408',
                  verticalAlign: 'text-bottom',
                  animation:     'blink 1s step-start infinite',
                }}
              />
            </div>
          </div>

          {/* Layer 2 (middle): Carriage / roller assembly */}
          <div
            style={{
              position: 'absolute',
              top:      CARRIAGE_TOP,
              left:     CARRIAGE_IN_WRAPPER_X,
              width:    CARRIAGE_W,
              height:   CARRIAGE_H,
              zIndex:   20,
            }}
          >
            <Image
              src="/carraige.png"
              alt="Typewriter carriage"
              fill
              style={{ objectFit: 'fill' }}
              sizes={`${CARRIAGE_W}px`}
            />
          </div>
        </div>

        {/* Layer 3 (front): Keyboard body — static, never moves */}
        <div
          style={{
            position: 'absolute',
            top:      MACHINE_TOP,
            left:     MACHINE_LEFT,
            width:    MACHINE_W,
            height:   MACHINE_H,
            zIndex:   10,
          }}
        >
          <Image
            src="/machine-bottom.png"
            alt="Typewriter keyboard"
            fill
            style={{ objectFit: 'fill' }}
            sizes={`${MACHINE_W}px`}
          />
        </div>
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
