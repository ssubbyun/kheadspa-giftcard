'use client';

import React from 'react';
import {
  INTAKE_BEFORE_YOU_SIGN,
  INTAKE_HEADER,
  INTAKE_QUESTIONS,
  IntakeQuestion,
  formatIntakeDateInput,
} from '@/lib/intake-schema';
import SignaturePad from './SignaturePad';

interface IntakeFormStepProps {
  lang: 'ko' | 'en';
  answers: Record<string, string | string[] | boolean>;
  onChangeAnswer: (id: string, value: string | string[] | boolean) => void;
  consentElectronic: boolean;
  onChangeConsentElectronic: (val: boolean) => void;
  signatureDataUrl: string;
  onChangeSignature: (dataUrl: string) => void;
}

export default function IntakeFormStep({
  lang,
  answers,
  onChangeAnswer,
  consentElectronic,
  onChangeConsentElectronic,
  signatureDataUrl,
  onChangeSignature,
}: IntakeFormStepProps) {
  const toggleMulti = (q: IntakeQuestion, optionValue: string) => {
    const current = Array.isArray(answers[q.id]) ? (answers[q.id] as string[]) : [];
    const exists = current.includes(optionValue);

    if (exists) {
      onChangeAnswer(
        q.id,
        current.filter((item) => item !== optionValue)
      );
      return;
    }

    if (q.exclusiveOption) {
      if (optionValue === q.exclusiveOption) {
        onChangeAnswer(q.id, [optionValue]);
        return;
      }
      const withoutExclusive = current.filter((item) => item !== q.exclusiveOption);
      if (q.maxSelections && withoutExclusive.length >= q.maxSelections) return;
      onChangeAnswer(q.id, [...withoutExclusive, optionValue]);
      return;
    }

    if (q.maxSelections && current.length >= q.maxSelections) {
      return;
    }

    onChangeAnswer(q.id, [...current, optionValue]);
  };

  const renderField = (q: IntakeQuestion) => {
    const val = answers[q.id];
    if (q.type === 'date') {
      return (
        <input
          type="text"
          inputMode="numeric"
          autoComplete="bday"
          value={typeof val === 'string' ? val : ''}
          onChange={(e) => onChangeAnswer(q.id, formatIntakeDateInput(e.target.value))}
          placeholder="MM/DD/YYYY"
          className="w-full sm:w-64 px-3.5 py-2.5 rounded-xl border border-[#d6c9bf] bg-white text-sm text-[#061910] focus:outline-none focus:border-[#061910]"
        />
      );
    }

    if (q.type === 'text') {
      return (
        <input
          type="text"
          value={typeof val === 'string' ? val : ''}
          onChange={(e) => onChangeAnswer(q.id, e.target.value)}
          placeholder={lang === 'ko' ? '내용을 입력해 주세요' : 'Type your answer'}
          className="w-full px-3.5 py-2.5 rounded-xl border border-[#d6c9bf] bg-white text-sm text-[#061910] focus:outline-none focus:border-[#061910]"
        />
      );
    }

    if (q.type === 'textarea') {
      return (
        <textarea
          rows={3}
          value={typeof val === 'string' ? val : ''}
          onChange={(e) => onChangeAnswer(q.id, e.target.value)}
          placeholder={lang === 'ko' ? '특이사항을 자유롭게 적어주세요' : 'Share any details'}
          className="w-full px-3.5 py-2.5 rounded-xl border border-[#d6c9bf] bg-white text-sm text-[#061910] focus:outline-none focus:border-[#061910]"
        />
      );
    }

    if (q.type === 'single_select') {
      return (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(q.options || []).map((opt) => {
              const active = val === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeAnswer(q.id, opt.value)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition-all cursor-pointer text-left ${
                    active
                      ? 'bg-[#061910] text-white border-[#061910] shadow-sm'
                      : 'bg-white text-[#2f3632] border-[#d6c9bf] hover:border-[#061910]'
                  }`}
                >
                  {lang === 'ko' ? opt.labelKo : opt.labelEn}
                </button>
              );
            })}
          </div>

          {q.conditionalFollowUp && val === q.conditionalFollowUp.triggerValue && (
            <div className="p-3.5 rounded-xl bg-[#fef1e9]/70 border border-[#e5c9a8] space-y-2">
              <div className="text-xs font-semibold text-[#061910]">
                {lang === 'ko' ? q.conditionalFollowUp.labelKo : q.conditionalFollowUp.labelEn}
                {q.conditionalFollowUp.required && <span className="text-rose-600 ml-1">*</span>}
              </div>
              <p className="text-[11px] text-[#5c6560] leading-relaxed">
                {lang === 'ko' ? q.conditionalFollowUp.helperKo : q.conditionalFollowUp.helperEn}
              </p>
              <textarea
                rows={3}
                value={
                  typeof answers[q.conditionalFollowUp.fieldId] === 'string'
                    ? (answers[q.conditionalFollowUp.fieldId] as string)
                    : ''
                }
                onChange={(e) =>
                  onChangeAnswer(q.conditionalFollowUp!.fieldId, e.target.value)
                }
                placeholder={
                  lang === 'ko' ? '세부 내용을 입력해 주세요 *' : 'Please share details *'
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#d6c9bf] bg-white text-sm text-[#061910] focus:outline-none focus:border-[#061910]"
              />
            </div>
          )}
        </div>
      );
    }

    if (q.type === 'multi_select') {
      const selected = Array.isArray(val) ? val : [];
      const limitReached = Boolean(q.maxSelections && selected.length >= q.maxSelections);
      return (
        <div className="flex flex-wrap gap-1.5">
          {(q.options || []).map((opt) => {
            const active = selected.includes(opt.value);
            const disabled = !active && limitReached && opt.value !== q.exclusiveOption;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={disabled}
                onClick={() => toggleMulti(q, opt.value)}
                className={`px-3 py-1.5 rounded-lg text-xs border transition-all text-left ${
                  active
                    ? 'bg-[#1b2e24] text-[#ffdea5] border-[#1b2e24] font-semibold cursor-pointer'
                    : disabled
                      ? 'bg-stone-100 text-stone-400 border-stone-200 cursor-not-allowed'
                      : 'bg-white text-[#424844] border-[#e2d7ce] hover:border-[#061910] cursor-pointer'
                }`}
              >
                {lang === 'ko' ? opt.labelKo : opt.labelEn}
              </button>
            );
          })}
        </div>
      );
    }

    return null;
  };

  return (
    <div className="space-y-6">
      <div className="p-4 rounded-2xl bg-[#fef1e9] border border-[#ece0d8]">
        <h3 className="text-sm font-bold text-[#061910]">
          {lang === 'ko' ? INTAKE_HEADER.titleKo : INTAKE_HEADER.titleEn}
        </h3>
        <p className="text-xs text-[#424844] mt-1">
          {lang === 'ko' ? INTAKE_HEADER.subtitleKo : INTAKE_HEADER.subtitleEn}
        </p>
      </div>

      <div className="space-y-4">
        {INTAKE_QUESTIONS.map((q) => (
          <div
            key={q.id}
            className={`p-4 rounded-2xl border ${
              q.section === 'medical'
                ? 'border-[#e5c9a8] bg-[#fffaf4]'
                : 'border-[#ece0d8] bg-white'
            }`}
          >
            <div className="text-xs sm:text-sm font-semibold text-[#061910] mb-1.5">
              <span>{q.number}. </span>
              <span>{lang === 'ko' ? q.labelKo : q.labelEn}</span>
              {(q.noteEn || q.noteKo) && (
                <span className="ml-1.5 text-[11px] font-normal text-[#775a19]">
                  ({lang === 'ko' ? q.noteKo : q.noteEn})
                </span>
              )}
              {q.required && <span className="text-rose-600 ml-1">*</span>}
            </div>
            {(q.helperEn || q.helperKo) && (
              <p className="text-[11px] text-[#5c6560] mb-2.5 leading-relaxed">
                {lang === 'ko' ? q.helperKo : q.helperEn}
              </p>
            )}
            {renderField(q)}
          </div>
        ))}
      </div>

      <div className="p-5 rounded-2xl border border-[#d6c9bf] bg-[#fffaf6] space-y-3.5">
        <div className="text-xs font-bold uppercase tracking-wider text-[#775a19]">
          {lang === 'ko' ? INTAKE_BEFORE_YOU_SIGN.headingKo : INTAKE_BEFORE_YOU_SIGN.headingEn}
        </div>

        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={answers[INTAKE_BEFORE_YOU_SIGN.accuracyId] === true}
            onChange={(e) => onChangeAnswer(INTAKE_BEFORE_YOU_SIGN.accuracyId, e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#061910]"
          />
          <span className="text-xs text-[#061910] leading-relaxed">
            {lang === 'ko' ? INTAKE_BEFORE_YOU_SIGN.accuracyKo : INTAKE_BEFORE_YOU_SIGN.accuracyEn}{' '}
            <span className="text-rose-600">*</span>
          </span>
        </label>

        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={answers[INTAKE_BEFORE_YOU_SIGN.belongingsId] === true}
            onChange={(e) => onChangeAnswer(INTAKE_BEFORE_YOU_SIGN.belongingsId, e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#061910]"
          />
          <span className="text-xs text-[#061910] leading-relaxed">
            {lang === 'ko' ? INTAKE_BEFORE_YOU_SIGN.belongingsKo : INTAKE_BEFORE_YOU_SIGN.belongingsEn}{' '}
            <span className="text-rose-600">*</span>
          </span>
        </label>

        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={consentElectronic}
            onChange={(e) => onChangeConsentElectronic(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-[#061910]"
          />
          <span className="text-xs font-semibold text-[#061910] leading-relaxed">
            {lang === 'ko' ? INTAKE_BEFORE_YOU_SIGN.electronicKo : INTAKE_BEFORE_YOU_SIGN.electronicEn}{' '}
            <span className="text-rose-600">*</span>
          </span>
        </label>

        <div className="pt-2">
          <SignaturePad lang={lang} value={signatureDataUrl} onChange={onChangeSignature} />
        </div>
      </div>
    </div>
  );
}
