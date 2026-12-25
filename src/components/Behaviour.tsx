"use client";
import { useEffect } from "react";

// Loaded in the browser only, and only by the page that needs it (PDF.js cannot even load on the server).
const BEHAVIOURS = {
  company: () => import("../lib/company-form").then((m) => m.initCompanyForm),
  settings: () => import("../lib/settings-form").then((m) => m.initSettingsForm),
  pdf: () => import("../lib/pdf-viewer").then((m) => m.initPdfViewer),
  runLog: () => import("../lib/run-log").then((m) => m.initRunLog),
  viewer3d: () => import("../lib/viewer").then((m) => m.enable3d),
};

/** Attaches a page's behaviour to the markup the server drew, and detaches it when the page goes. */
export function Behaviour({ name }: { name: keyof typeof BEHAVIOURS }) {
  useEffect(() => {
    let gone = false;
    let stop = () => {};
    void BEHAVIOURS[name]().then((init) => {
      if (!gone) stop = init();
    });
    return () => {
      gone = true;
      stop();
    };
  }, [name]);
  return null;
}
