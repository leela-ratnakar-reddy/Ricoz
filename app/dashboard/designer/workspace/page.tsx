"use client";

import React from "react";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { DashboardSidebar } from "@/components/DashboardSidebar";
import { ProjectWorkspaceView } from "@/components/marketplace/ProjectWorkspaceView";

export default function DesignerWorkspacePage() {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground selection:bg-accent selection:text-[#FFF9F3]">
      <Navbar />
      <div className="flex-1 flex flex-col lg:flex-row max-w-7xl w-full mx-auto">
        <DashboardSidebar role="designer" />
        <main className="flex-1 p-6 lg:p-10 overflow-y-auto">
          <ProjectWorkspaceView role="talent" />
        </main>
      </div>
      <Footer />
    </div>
  );
}
