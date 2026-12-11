import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Check, Delete, X} from 'lucide-react';
import {SoundSettings} from '../types/survey';
import {vibrateDevice} from '../utils/soundEngine';

interface NumericKeypadProps {
  sound?: SoundSettings;
}

function isNumericPadTarget(el: EventTarget | null): el is HTMLInputElement {
  if (!(el instanceof HTMLInputElement)) return false;
  if (el.disabled || el.readOnly) return false;
  if (el.dataset.noNumericPad === 'true') return false;
  const type = (el.type || 'text').toLowerCase();
  if (
    type === 'range' ||
    type === 'checkbox' ||
    type === 'radio' ||
    type === 'file' ||
    type === 'button' ||
    type === 'submit' ||
    type === 'reset' ||
    type === 'hidden' ||
    type === 'date' ||
    type === 'time' ||
    type === 'color'
  ) {
    return false;
  }
  const inputMode = (el.getAttribute('inputmode') || el.inputMode || '').toLowerCase();
  return (
    type === 'number' ||
    inputMode === 'decimal' ||
    inputMode === 'numeric' ||
    el.dataset.numericPad === 'true'
  );
}

function resolveInputLabel(el: HTMLInputElement): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return aria;
  const labelEl = el.closest('label');
  if (labelEl) {
    const clone = labelEl.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('input,select,textarea,button').forEach((n) => n.remove());
    const txt = clone.textContent?.trim();
    if (txt) return txt.slice(0, 28);
  }
  const prevText = el.previousElementSibling?.textContent?.trim();
  if (prevText && prevText.length <= 28) return prevText;
  if (el.placeholder) return el.placeholder;
  return '数値入力';
}

function dispatchNativeInputValue(el: HTMLInputElement, nextVal: string) {
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  if (desc?.set) {
    desc.set.call(el, nextVal);
  } else {
    el.value = nextVal;
  }
  el.dispatchEvent(new Event('input', {bubbles: true}));
  el.dispatchEvent(new Event('change', {bubbles: true}));
}

export const NumericKeypad: React.FC<NumericKeypadProps> = ({sound}) => {
  const [activeEl, setActiveEl] = useState<HTMLInputElement | null>(null);
  const [fieldLabel, setFieldLabel] = useState<string>('数値入力');
  const [draft, setDraft] = useState<string>('');
  const activeElRef = useRef<HTMLInputElement | null>(null);
  const replaceOnNextDigitRef = useRef<boolean>(false);

  const commitDraftToInput = useCallback((el: HTMLInputElement, nextDraft: string) => {
    if (el.type === 'number') {
      // HTML5 <input type="number"> discards incomplete "-" or trailing "." strings
      if (nextDraft === '' || /^-?\d+(\.\d+)?$/.test(nextDraft)) {
        dispatchNativeInputValue(el, nextDraft);
      } else if (/^-?\d+\.$/.test(nextDraft)) {
        // Push integer part now; keep trailing dot in keypad preview for the next fractional digit
        dispatchNativeInputValue(el, nextDraft.slice(0, -1));
      }
      return;
    }
    dispatchNativeInputValue(el, nextDraft);
  }, []);

  const finalizeIncompleteDraft = useCallback((el: HTMLInputElement, currentDraft: string) => {
    let cleaned = currentDraft;
    if (cleaned === '-' || cleaned === '-.' || cleaned === '.') {
      cleaned = '';
    } else if (cleaned.endsWith('.')) {
      cleaned = cleaned.slice(0, -1);
    }
    if (cleaned !== currentDraft) {
      setDraft(cleaned);
    }
    if (el.isConnected) {
      dispatchNativeInputValue(el, cleaned);
    }
  }, []);

  useEffect(() => {
    const handleFocusIn = (e: FocusEvent) => {
      if (!isNumericPadTarget(e.target)) {
        return;
      }
      const el = e.target;
      activeElRef.current = el;
      setActiveEl(el);
      setFieldLabel(resolveInputLabel(el));
      setDraft(el.value ?? '');
      replaceOnNextDigitRef.current = false;
      window.setTimeout(() => {
        if (document.activeElement === el && el.isConnected) {
          try {
            el.scrollIntoView({block: 'center', behavior: 'smooth'});
          } catch {
            // ignore
          }
        }
      }, 60);
    };

    const handleFocusOut = () => {
      window.setTimeout(() => {
        const cur = document.activeElement;
        if (!isNumericPadTarget(cur)) {
          if (activeElRef.current) {
            finalizeIncompleteDraft(activeElRef.current, activeElRef.current.value ?? '');
          }
          activeElRef.current = null;
          setActiveEl(null);
        }
      }, 40);
    };

    const handleNativeInput = (e: Event) => {
      if (e.target === activeElRef.current && e.target instanceof HTMLInputElement) {
        setDraft(e.target.value ?? '');
      }
    };

    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    document.addEventListener('input', handleNativeInput, true);
    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      document.removeEventListener('input', handleNativeInput, true);
    };
  }, [finalizeIncompleteDraft]);

  if (!activeEl) return null;

  const tapFeedback = () => {
    vibrateDevice(12, sound);
  };

  const applyDraft = (next: string) => {
    setDraft(next);
    replaceOnNextDigitRef.current = false;
    commitDraftToInput(activeEl, next);
  };

  const handleDigit = (digit: string) => {
    tapFeedback();
    const base = replaceOnNextDigitRef.current ? '' : draft;
    if (base === '0') {
      applyDraft(digit);
    } else if (base === '-0') {
      applyDraft(`-${digit}`);
    } else {
      applyDraft(`${base}${digit}`);
    }
  };

  const handleDot = () => {
    tapFeedback();
    const base = replaceOnNextDigitRef.current ? '' : draft;
    if (base.includes('.')) return;
    if (base === '' || base === '-') {
      applyDraft(`${base}0.`);
    } else {
      applyDraft(`${base}.`);
    }
  };

  const handleToggleSign = () => {
    tapFeedback();
    if (draft.startsWith('-')) {
      applyDraft(draft.slice(1));
    } else if (draft === '') {
      applyDraft('-');
    } else {
      applyDraft(`-${draft}`);
    }
  };

  const handleBackspace = () => {
    tapFeedback();
    if (draft.length <= 1) {
      applyDraft('');
    } else {
      applyDraft(draft.slice(0, -1));
    }
  };

  const handleClear = () => {
    tapFeedback();
    applyDraft('');
  };

  const handleDone = () => {
    tapFeedback();
    finalizeIncompleteDraft(activeEl, draft);
    activeEl.blur();
    activeElRef.current = null;
    setActiveEl(null);
  };

  const preventBlur = (e: React.PointerEvent) => {
    e.preventDefault();
  };

  return (
    <div
      role="region"
      aria-label="数字入力ボタン"
      onPointerDown={preventBlur}
      className="fixed inset-x-0 bottom-0 z-[90] flex justify-center pointer-events-none pb-safe px-2"
    >
      <div className="pointer-events-auto w-full max-w-md rounded-t-2xl bg-slate-900 text-white border-t-2 border-x border-[#CA8A04] shadow-2xl p-2 space-y-1.5 select-none touch-manipulation">
        {/* Top Value Preview + Done Bar */}
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0 flex-1 flex items-center gap-2">
            <span className="text-[11px] font-bold text-amber-300 truncate max-w-[130px]">
              {fieldLabel}
            </span>
            <div className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-slate-800 border border-slate-700 font-mono text-sm font-extrabold text-right text-[#FEF08A] flex items-center justify-end truncate tabular-nums">
              {draft || '0'}
            </div>
          </div>
          <button
            type="button"
            onPointerDown={preventBlur}
            onClick={handleDone}
            aria-label="入力完了"
            className="h-8 px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 font-extrabold text-xs flex items-center gap-1 shrink-0"
          >
            <Check className="w-3.5 h-3.5" />
            <span>確定</span>
          </button>
          <button
            type="button"
            onPointerDown={preventBlur}
            onClick={handleDone}
            aria-label="数字パッドを閉じる"
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 4x4 Calculator Numeric Button Grid */}
        <div className="grid grid-cols-4 gap-1.5 font-mono">
          {(['7', '8', '9'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onPointerDown={preventBlur}
              onClick={() => handleDigit(d)}
              className="h-11 rounded-xl bg-slate-800 hover:bg-slate-700 active:bg-[#CA8A04] active:text-slate-950 text-lg font-extrabold border border-slate-700"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onPointerDown={preventBlur}
            onClick={handleBackspace}
            aria-label="1文字削除"
            className="h-11 rounded-xl bg-slate-700 hover:bg-slate-600 active:bg-slate-500 text-amber-200 font-sans text-xs font-extrabold flex items-center justify-center gap-1 border border-slate-600"
          >
            <Delete className="w-4 h-4" />
            <span>⌫</span>
          </button>

          {(['4', '5', '6'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onPointerDown={preventBlur}
              onClick={() => handleDigit(d)}
              className="h-11 rounded-xl bg-slate-800 hover:bg-slate-700 active:bg-[#CA8A04] active:text-slate-950 text-lg font-extrabold border border-slate-700"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onPointerDown={preventBlur}
            onClick={handleClear}
            className="h-11 rounded-xl bg-red-900/70 hover:bg-red-800 active:bg-red-700 text-red-100 font-sans text-xs font-extrabold border border-red-700/80"
          >
            クリア
          </button>

          {(['1', '2', '3'] as const).map((d) => (
            <button
              key={d}
              type="button"
              onPointerDown={preventBlur}
              onClick={() => handleDigit(d)}
              className="h-11 rounded-xl bg-slate-800 hover:bg-slate-700 active:bg-[#CA8A04] active:text-slate-950 text-lg font-extrabold border border-slate-700"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onPointerDown={preventBlur}
            onClick={handleToggleSign}
            className="h-11 rounded-xl bg-slate-700 hover:bg-slate-600 active:bg-slate-500 text-white text-base font-extrabold border border-slate-600"
          >
            +/−
          </button>

          <button
            type="button"
            onPointerDown={preventBlur}
            onClick={() => handleDigit('0')}
            className="col-span-2 h-11 rounded-xl bg-slate-800 hover:bg-slate-700 active:bg-[#CA8A04] active:text-slate-950 text-lg font-extrabold border border-slate-700"
          >
            0
          </button>
          <button
            type="button"
            onPointerDown={preventBlur}
            onClick={handleDot}
            className="h-11 rounded-xl bg-slate-800 hover:bg-slate-700 active:bg-[#CA8A04] active:text-slate-950 text-xl font-extrabold border border-slate-700"
          >
            .
          </button>
          <button
            type="button"
            onPointerDown={preventBlur}
            onClick={handleDone}
            className="h-11 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] active:bg-[#CA8A04] text-slate-950 font-sans text-xs font-extrabold border border-[#CA8A04]"
          >
            完了
          </button>
        </div>
      </div>
    </div>
  );
};
