'use client';

import React, { useRef, useState } from 'react';
import { Eraser, PenTool } from 'lucide-react';

interface SignaturePadProps {
  lang: 'ko' | 'en';
  value: string;
  onChange: (dataUrl: string) => void;
}

export default function SignaturePad({ lang, value, onChange }: SignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drawing, setDrawing] = useState(false);

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / rect.width,
      y: ((e.clientY - rect.top) * canvas.height) / rect.height,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pos = getPos(e);
    ctx.strokeStyle = '#061910';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pos.x, pos.y);
    setDrawing(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const pos = getPos(e);
    ctx.lineTo(pos.x, pos.y);
    ctx.stroke();
  };

  const handlePointerUp = () => {
    if (!drawing) return;
    setDrawing(false);
    const canvas = canvasRef.current;
    if (canvas) {
      onChange(canvas.toDataURL('image/png'));
    }
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    onChange('');
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#061910]">
          <PenTool className="w-3.5 h-3.5 text-[#775a19]" />
          {lang === 'ko' ? '고객 전자 서명 *' : 'Client Signature *'}
        </span>
        <button
          type="button"
          onClick={handleClear}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-[#424844] bg-[#fef1e9] hover:bg-[#ece0d8] transition-colors cursor-pointer"
        >
          <Eraser className="w-3 h-3" />
          <span>{lang === 'ko' ? '지우기' : 'Clear'}</span>
        </button>
      </div>
      <div className="rounded-xl border border-[#d6c9bf] bg-white overflow-hidden touch-none">
        <canvas
          ref={canvasRef}
          width={560}
          height={160}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="w-full h-36 cursor-crosshair block"
        />
      </div>
      <p className="text-[11px] text-[#5c6560]">
        {value
          ? lang === 'ko'
            ? '서명이 입력되었습니다.'
            : 'Signature captured.'
          : lang === 'ko'
            ? '손가락 또는 마우스로 위 영역에 서명해 주세요.'
            : 'Sign inside the box using your finger or mouse.'}
      </p>
    </div>
  );
}
