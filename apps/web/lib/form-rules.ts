'use client';
import { useEffect, useState } from 'react';
import { act } from './api';

interface Rule { hidden?: boolean; required?: boolean; label?: string }
let cache: Promise<any> | null = null;
export const invalidateFormRules = () => { cache = null; };

/** The workspace's rules for a form: which fields are hidden, renamed or required. */
export function useFormRules(form: 'customer' | 'product') {
  const [rules, setRules] = useState<Record<string, Rule>>({});
  useEffect(() => {
    let live = true;
    (cache ||= act('forms.get', {})).then((d: any) => { if (live) setRules(d?.rules?.[form] || {}); }).catch(() => { cache = null; });
    return () => { live = false; };
  }, [form]);
  return {
    show: (k: string) => !rules[k]?.hidden,
    label: (k: string, fallback: string) => `${rules[k]?.label || fallback}${rules[k]?.required ? ' *' : ''}`,
    required: (k: string) => !!rules[k]?.required,
  };
}
