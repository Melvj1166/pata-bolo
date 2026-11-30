import { useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { fetchConfig, fetchScenarios } from "./api";
import { useStore } from "./store";
import { Footer, Header, Toasts } from "./components/Layout";
import Home from "./pages/Home";
import Console from "./pages/Console";
import Driver from "./pages/Driver";
import Memory from "./pages/Memory";

export default function App() {
  const setConfig = useStore((s) => s.setConfig);
  const setScenarios = useStore((s) => s.setScenarios);

  useEffect(() => {
    void fetchConfig().then(setConfig);
    void fetchScenarios().then((list) => list && setScenarios(list));
  }, [setConfig, setScenarios]);

  return (
    <BrowserRouter>
      <div className="flex h-full flex-col">
        <Header />
        <main className="min-h-0 flex-1 overflow-auto">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/live" element={<Console live />} />
            <Route path="/console/:scenarioId" element={<Console />} />
            <Route path="/driver/:scenarioId" element={<Driver />} />
            <Route path="/memory" element={<Memory />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        <Footer />
        <Toasts />
      </div>
    </BrowserRouter>
  );
}
