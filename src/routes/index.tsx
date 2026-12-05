import { createFileRoute } from "@tanstack/react-router";
import App from "@/orbit/App";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Orbit Trader — Automação M1, M5 e M15" },
      {
        name: "description",
        content:
          "Contagem de quatro velas em M1, M5 ou M15 e entrada automática na quinta vela pela extensão da corretora.",
      },
      { property: "og:title", content: "Orbit Trader — Automação M1, M5 e M15" },
      {
        property: "og:description",
        content:
          "Contagem de quatro velas em M1, M5 ou M15 e entrada automática na quinta vela pela extensão da corretora.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: App,
});
