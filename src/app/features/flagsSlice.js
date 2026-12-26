import { createSlice } from "@reduxjs/toolkit";
import { readLocalOverrides, resolveFlags } from "../../config/flags";

function initialState() {
  const overrides = readLocalOverrides();
  return {
    server: null, // flags from the API for the signed-in user, or null
    overrides,
    values: resolveFlags({ server: null, overrides }),
    source: "env", // "env" | "server" | "device" (WP15: the server's last answer, kept on the device)
  };
}

export const flagsSlice = createSlice({
  name: "flags",
  initialState,
  reducers: {
    setServerFlags: (state, action) => {
      state.server = action.payload || {};
      state.source = "server";
      state.values = resolveFlags({ server: state.server, overrides: state.overrides });
    },
    // Deaf-first WP15: the server could not be reached, and this account's flags as it last gave
    // them are on the device (features/offline/lastFlags.js says when that is allowed).
    setLastKnownFlags: (state, action) => {
      state.server = action.payload || {};
      state.source = "device";
      state.values = resolveFlags({ server: state.server, overrides: state.overrides });
    },
    clearServerFlags: (state) => {
      state.server = null;
      state.source = "env";
      state.values = resolveFlags({ server: null, overrides: state.overrides });
    },
    setOverrides: (state, action) => {
      state.overrides = action.payload || {};
      state.values = resolveFlags({ server: state.server, overrides: state.overrides });
    },
  },
});

export const { setServerFlags, setLastKnownFlags, clearServerFlags, setOverrides } = flagsSlice.actions;

export default flagsSlice.reducer;
