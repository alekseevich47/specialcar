import { create } from "zustand";
import { persist } from "zustand/middleware";

interface Session {
  token: string;
  setToken: (token: string) => void;
  clear: () => void;
}

export const useSession = create<Session>()(
  persist(
    (set) => ({
      token: "",
      setToken: (token) => set({ token }),
      clear: () => set({ token: "" }),
    }),
    { name: "specialcar-session" },
  ),
);
