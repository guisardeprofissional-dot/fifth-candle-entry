import { createFileRoute } from "@tanstack/react-router";
import App from "@/orbit/App";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Orbit Trader — Análise Técnica M5 & M15" },
      { name: "description", content: "Analise tecnica institucional em M5 e M15 com leitura multimodal de graficos para execucao manual." },
      { property: "og:title", content: "Orbit Trader — Análise Técnica M5 & M15" },
      { property: "og:description", content: "Analise tecnica institucional em M5 e M15 com leitura multimodal de graficos para execucao manual." },
    ],
  }),
  component: App,
});
