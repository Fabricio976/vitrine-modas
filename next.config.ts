import type { NextConfig } from "next";

const emDesenvolvimento = process.env.NODE_ENV !== "production";

// O app só fala com a própria origem e com o Supabase. A URL vem do env em
// vez de escrita à mão para o CSP não silenciosamente bloquear tudo no dia em
// que o projeto Supabase mudar — o wss é o realtime/refresh de sessão.
const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const origensSupabase = supabase
  ? `${supabase} ${supabase.replace(/^https:/, "wss:")}`
  : "";

const csp = [
  "default-src 'self'",
  // 'unsafe-inline' é o limite prático sem nonce: o Next injeta os scripts de
  // hidratação inline em toda página. O que continua valendo é o 'self' — um
  // script de domínio externo não carrega, que é o vetor que importa aqui.
  // 'unsafe-eval' só em dev, onde o Turbopack precisa dele para o HMR.
  // 'wasm-unsafe-eval' e o que deixa o decodificador de codigo de barras
  // compilar seu WebAssembly. E bem mais estreito que 'unsafe-eval': permite
  // compilar wasm, nao avaliar string como codigo.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${emDesenvolvimento ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  // blob: e data: cobrem o PDF da nota fiscal lido no cliente antes do upload.
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // wss/https além de ws/http porque --experimental-https troca o dev server
  // pra HTTPS (necessário pro getUserMedia da câmera funcionar fora do
  // localhost — ver Permissions-Policy abaixo) e o HMR passa a subir por wss.
  `connect-src 'self' ${origensSupabase}${emDesenvolvimento ? " ws: wss: http://localhost:* https://localhost:*" : ""}`,
  "worker-src 'self'", // sw.js, o service worker do modo offline
  "manifest-src 'self'",
  "frame-ancestors 'none'", // o mesmo que X-Frame-Options, para navegador moderno
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  ...(emDesenvolvimento ? [] : ["upgrade-insecure-requests"]),
]
  .filter(Boolean)
  .join("; ");

const nextConfig: NextConfig = {
  // Sem isso o Next.js recusa em dev qualquer requisição que não venha de
  // localhost — o celular na rede local chega a abrir a conexão TCP, mas o
  // Next responde bloqueando por origem. Ajuste o IP se o da máquina mudar.
  // 172.23.160.1 é a interface virtual do Hyper-V/WSL (vEthernet Default
  // Switch) — só alcançável de dentro da própria máquina. O celular na
  // mesma Wi-Fi precisa do IP real da rede (192.168.0.126, ajustar se mudar).
  allowedDevOrigins: ["172.23.160.1", "192.168.0.126"],
  images: {
    // As únicas imagens do app são a logo (public/logo.png), renderizada em
    // dois tamanhos fixos — não vale a pena configurar Cloudflare Images só
    // para isso. unoptimized serve o PNG puro, sem redimensionar no request.
    unoptimized: true,
  },
  async headers() {
    return [
      {
        source: "/:caminho*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          // O app inteiro fica atrás de login e não tem nada para ser embutido
          // em outro site, então negar moldura é grátis e mata clickjacking.
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Impede que a URL da loja vaze no Referer ao clicar para fora.
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // O leitor de código de barras usa a câmera do próprio celular, na
          // própria origem — o resto continua desligado por padrão.
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=()",
          },
          // HSTS só faz sentido sobre HTTPS de verdade: em dev o host é http e
          // o header prenderia o navegador num redirect que localhost não serve.
          ...(emDesenvolvimento
            ? []
            : [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=63072000; includeSubDomains",
                },
              ]),
        ],
      },
    ];
  },
};

export default nextConfig;

import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
initOpenNextCloudflareForDev();
