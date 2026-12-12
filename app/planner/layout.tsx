import type { ReactNode } from "react";
import "./planner.css";
import AuthGate from "./auth-gate";
import { DiscordSync } from "./discord-sync";
import CharacterTheme from "./character-theme";

export default function PlannerLayout({ children }: { children: ReactNode }) {
  return <AuthGate><DiscordSync/><CharacterTheme>{children}</CharacterTheme></AuthGate>;
}
