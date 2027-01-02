import "./app/zodConfig.ts"; // before any module that builds a zod schema
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import "./app/auth.ts"; // configures Amplify before anything asks for a token
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
