import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Sem isso o Next.js recusa em dev qualquer requisição que não venha de
  // localhost — o celular na rede local chega a abrir a conexão TCP, mas o
  // Next responde bloqueando por origem. Ajuste o IP se o da máquina mudar.
  allowedDevOrigins: ["192.168.0.107"],
};

export default nextConfig;
