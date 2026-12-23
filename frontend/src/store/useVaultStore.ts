import { create } from "zustand";
import { api } from "../api/client";
import type {
  FactConflict,
  FactItem,
  FactItemCreate,
  VerificationStatus,
} from "../types/fact";

export interface VaultState {
  facts: FactItem[];
  factsById: Record<string, FactItem>;
  conflicts: FactConflict[];
  filterType: string;
  filterStatus: string;
  searchQuery: string;
  loading: boolean;

  loadVault: () => Promise<void>;
  setFilter: (patch: {
    filterType?: string;
    filterStatus?: string;
    searchQuery?: string;
  }) => void;
  createFact: (payload: FactItemCreate) => Promise<FactItem>;
  setFactStatus: (id: string, status: VerificationStatus) => Promise<void>;
  deleteFact: (id: string) => Promise<void>;
  batchDeleteFacts: (ids: string[]) => Promise<number>;
  resolveConflict: (conflictId: string, resolvedFactId: string) => Promise<void>;
}

function indexFacts(items: FactItem[]): Record<string, FactItem> {
  const map: Record<string, FactItem> = {};
  for (const item of items) map[item.id] = item;
  return map;
}

export const useVaultStore = create<VaultState>((set, get) => ({
  facts: [],
  factsById: {},
  conflicts: [],
  filterType: "all",
  filterStatus: "all",
  searchQuery: "",
  loading: false,

  loadVault: async () => {
    set({ loading: true });
    try {
      const [facts, conflicts] = await Promise.all([
        api.listFacts(),
        api.listConflicts("open"),
      ]);
      set({ facts, factsById: indexFacts(facts), conflicts });
    } finally {
      set({ loading: false });
    }
  },

  setFilter: (patch) => set((state) => ({ ...state, ...patch })),

  createFact: async (payload) => {
    const created = await api.createFact(payload);
    const nextFacts = [created, ...get().facts];
    set({ facts: nextFacts, factsById: indexFacts(nextFacts) });
    return created;
  },

  setFactStatus: async (id, status) => {
    const updated = await api.updateFact(id, { verification_status: status });
    const nextFacts = get().facts.map((f) => (f.id === id ? updated : f));
    set({ facts: nextFacts, factsById: indexFacts(nextFacts) });
  },

  deleteFact: async (id) => {
    await api.deleteFact(id);
    const nextFacts = get().facts.filter((f) => f.id !== id);
    const conflicts = await api.listConflicts("open").catch(() => get().conflicts);
    set({ facts: nextFacts, factsById: indexFacts(nextFacts), conflicts });
  },

  batchDeleteFacts: async (ids) => {
    if (!ids.length) return 0;
    const res = await api.batchDeleteFacts(ids);
    const idSet = new Set(ids);
    const nextFacts = get().facts.filter((f) => !idSet.has(f.id));
    const conflicts = await api.listConflicts("open").catch(() => get().conflicts);
    set({ facts: nextFacts, factsById: indexFacts(nextFacts), conflicts });
    return res.deleted;
  },

  resolveConflict: async (conflictId, resolvedFactId) => {
    await api.resolveConflict(conflictId, resolvedFactId);
    await get().loadVault();
  },
}));
