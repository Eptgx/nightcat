import { defineStore } from "pinia";
import { ref } from "vue";
import type { PromptTemplate } from "../types/prompt";
import {
  DEFAULT_SYSTEM_PROMPTS,
  DEFAULT_USER_PROMPTS,
} from "../types/prompt";
import { syncToDB } from "../api/storage/database-service";

const STORAGE_KEY = "nightcat-prompts";

function generateId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function getDefaultPrompts(): PromptTemplate[] {
  const now = new Date().toISOString();
  const defaults: PromptTemplate[] = [];
  for (const p of DEFAULT_SYSTEM_PROMPTS) {
    defaults.push({
      ...p,
      id: generateId(),
      createdAt: now,
      updatedAt: now,
    });
  }
  for (const p of DEFAULT_USER_PROMPTS) {
    defaults.push({
      ...p,
      id: generateId(),
      createdAt: now,
      updatedAt: now,
    });
  }
  return defaults;
}

export const usePromptStore = defineStore("prompt", () => {
  const prompts = ref<PromptTemplate[]>(loadPrompts());

  function loadPrompts(): PromptTemplate[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PromptTemplate[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      /* ignore */
    }
    return getDefaultPrompts();
  }

  function savePrompts() {
    syncToDB(STORAGE_KEY, prompts.value);
  }

  function getByType(type: "system" | "user"): PromptTemplate[] {
    return prompts.value.filter((p) => p.type === type);
  }

  function addPrompt(data: Omit<PromptTemplate, "id" | "createdAt" | "updatedAt">) {
    const now = new Date().toISOString();
    prompts.value.push({
      ...data,
      id: generateId(),
      createdAt: now,
      updatedAt: now,
    });
    savePrompts();
  }

  function updatePrompt(id: string, data: Partial<Omit<PromptTemplate, "id" | "createdAt" | "updatedAt">>) {
    const idx = prompts.value.findIndex((p) => p.id === id);
    if (idx >= 0) {
      prompts.value[idx] = {
        ...prompts.value[idx],
        ...data,
        updatedAt: new Date().toISOString(),
      };
      savePrompts();
    }
  }

  function deletePrompt(id: string) {
    prompts.value = prompts.value.filter((p) => p.id !== id);
    savePrompts();
  }

  function getPrompt(id: string): PromptTemplate | undefined {
    return prompts.value.find((p) => p.id === id);
  }

  return {
    prompts,
    getByType,
    addPrompt,
    updatePrompt,
    deletePrompt,
    getPrompt,
  };
});
