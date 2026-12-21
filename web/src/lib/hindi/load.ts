"use client";

import { useSyncExternalStore } from "react";
import type { HindiEngine } from "./engine";

// The Hindi typing switch (one choice for the whole site, kept in this
// browser) and the engine, fetched the first time the switch is on.

const KEY = "rsvpvault-hindi-typing";
const listeners = new Set<() => void>();
let current: boolean | null = null;

function read(): boolean {
  if (current === null) {
    try {
      current = localStorage.getItem(KEY) === "on";
    } catch {
      current = false; // storage blocked: the choice lasts until the page closes
    }
  }
  return current;
}

export function setHindiTyping(on: boolean): void {
  current = on;
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* kept in memory */
  }
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useHindiTyping(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}

export type HindiTools = {
  engine: HindiEngine;
  romanise: (word: string) => string;
  romaniseText: (text: string) => string;
};
let tools: HindiTools | null = null;
let loading: Promise<HindiTools> | null = null;

/** The engine if it is already here (typing must not wait), else null. */
export const hindiToolsNow = () => tools;

export function loadHindiTools(): Promise<HindiTools> {
  loading ??= Promise.all([import("./engine"), import("./romanise")]).then(
    ([e, r]) => (tools = { engine: e.createEngine(), romanise: r.romanise, romaniseText: r.romaniseText }),
    (err) => {
      loading = null; // offline: try again on the next word
      throw err;
    },
  );
  return loading;
}

// What the writer decided this visit: the English behind each Hindi word, the
// spelling they picked for a word, and words they want left in English.
export const typedFor = new Map<string, string>();
export const chosen = new Map<string, string>();
export const keepEnglish = new Set<string>();
