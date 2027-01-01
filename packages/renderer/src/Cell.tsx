'use client';

import { useState } from 'react';
import {
  Avatar, Checkbox, Icon, ProgressBar, StatusPill, Switch,
} from '@tectonic/ui';
import type { CellCfg, ColCfg } from './types';
import { icon, num, pillTone, progressTone, str, tonePair, valueColor } from './helpers';

export interface CellProps {
  c: CellCfg;
  col?: ColCfg;
  /** Controlled checkbox state (table lifts selection for its bulk bar). */
  checked?: boolean;
  onCheck?: (on: boolean) => void;
}

/** Plain-text projection of a cell, used by table search / chip filtering. */
export function cellText(c: CellCfg): string {
  if (c == null) return '';
  if (typeof c === 'string' || typeof c === 'number') return String(c);
  return [c.t, c.s, c.p, c.m, c.who, c.l, c.heat]
    .filter((x) => x != null && x !== '')
    .map(String)
    .join(' ');
}

function TextCell({ text, sub, color, bold, mono, muted }: {
  text: string; sub?: string; color?: string;
  bold?: boolean; mono?: boolean; muted?: boolean;
}) {
  return (
    <>
      <span
        className={`r-cell-text${mono ? ' r-mono' : ''}`}
        style={{
          color: color ?? (muted ? 'var(--ink-muted)' : valueColor(text)),
          fontWeight: bold ? 600 : undefined,
        }}
        title={text}
      >
        {text}
      </span>
      {sub ? <span className="r-cell-sub" title={sub}>{sub}</span> : null}
    </>
  );
}

/**
 * One table cell in every format from docs/05 §3 / P_Block.
 * Checkbox and switch cells carry local state (checkbox can be lifted).
 */
export function Cell({ c, col, checked, onCheck }: CellProps) {
  const [localChk, setLocalChk] = useState<boolean | null>(null);
  const [localSw, setLocalSw] = useState<boolean | null>(null);
  void col; // alignment is applied by the row grid cell wrapper

  if (c == null || c === '') {
    return <span className="r-cell-text" style={{ color: 'var(--ink-subtle)' }}>—</span>;
  }
  if (typeof c === 'string' || typeof c === 'number') {
    return <TextCell text={String(c)} />;
  }

  if (c.p) {
    return (
      <StatusPill tone={pillTone(c.tone)} icon={icon(c.i)}>
        {c.p}
      </StatusPill>
    );
  }
  if (c.m) {
    return <TextCell text={c.m} sub={c.s} mono muted={c.muted} />;
  }
  if (c.who) {
    return (
      <span className="r-person">
        <Avatar name={c.who} size={24} tone={c.agent ? 'lime' : 'paper'} />
        <span className="r-person-text">
          <span className="r-cell-text" title={c.who}>{c.who}</span>
          {c.s ? <span className="r-cell-sub" title={c.s}>{c.s}</span> : null}
        </span>
      </span>
    );
  }
  if (c.pct != null) {
    const pct = num(c.pct);
    return (
      <ProgressBar
        value={pct}
        valueLabel={c.l ?? `${pct}%`}
        tone={progressTone(c.tone)}
        size="sm"
      />
    );
  }
  if (c.i) {
    // { i, t, c }: c is a subline in the designs, or a var(--…) colour.
    const isColor = typeof c.c === 'string' && c.c.startsWith('var(');
    return (
      <span className="r-icon-cell" style={isColor ? { color: c.c } : undefined}>
        <Icon name={icon(c.i, 'grid')} size={16} />
        <span className="r-person-text">
          <span className="r-cell-text" title={str(c.t)}>{str(c.t)}</span>
          {!isColor && c.c ? <span className="r-cell-sub" title={c.c}>{c.c}</span> : null}
        </span>
      </span>
    );
  }
  if (c.chk != null) {
    const on = checked ?? localChk ?? !!c.chk;
    return (
      <Checkbox
        label="Select row"
        hideLabel
        checked={on}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
          setLocalChk(e.target.checked);
          onCheck?.(e.target.checked);
        }}
      />
    );
  }
  if (c.sw != null) {
    const on = localSw ?? !!c.sw;
    return (
      <span className="r-switch-cell">
        <Switch label="Toggle" checked={on} onChange={setLocalSw} />
      </span>
    );
  }
  if (c.heat != null) {
    const [bg, fg] = tonePair(c.tone ?? 'neutral');
    return (
      <span className="r-heat" style={{ background: bg, color: fg }}>
        {String(c.heat)}
      </span>
    );
  }

  return (
    <TextCell
      text={str(c.t)}
      sub={c.s}
      bold={c.b}
      mono={c.mono}
      muted={c.muted}
      color={typeof c.c === 'string' && c.c.startsWith('var(') ? c.c : undefined}
    />
  );
}
