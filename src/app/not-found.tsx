import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Compass, Home, Layers, ShoppingCart, User } from "lucide-react";
import { Navbar } from "@/components/layout";
import { Footer } from "@/components/marketing";

export const metadata: Metadata = {
  title: "Página não encontrada (404)",
  description:
    "A página que você tentou acessar não foi encontrada. Volte para a loja ou monte seu Totem de Autoatendimento sob medida.",
  robots: {
    index: false,
    follow: true,
  },
};

export default function NotFoundPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#090a0f] text-[#1d1d1f] dark:text-slate-100 transition-colors duration-300">
      <Navbar />

      <main className="flex-1 flex items-center justify-center px-4 py-14 sm:py-24">
        <div className="w-full max-w-2xl mx-auto text-center space-y-8">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider bg-[#0071e3]/10 text-[#0071e3] dark:text-cyan-400 border border-[#0071e3]/20">
              <Compass className="w-3.5 h-3.5 shrink-0" />
              Erro 404 • Página não encontrada
            </span>

            <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-[#1d1d1f] dark:text-white leading-tight">
              Ops! Este endereço não existe ou foi movido.
            </h1>

            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-xl mx-auto leading-relaxed">
              Não encontramos a página solicitada. Você pode voltar para a página inicial da loja
              ou abrir o configurador para montar seu Totem de Autoatendimento sob medida.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
            <Link
              href="/monte-seu-totem"
              className="min-h-[48px] px-7 py-3.5 rounded-full bg-[#0071e3] hover:bg-[#0077ed] text-white font-bold text-sm sm:text-base shadow-xl shadow-blue-500/20 active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2"
            >
              <span>Montar meu Totem</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>

            <Link
              href="/"
              className="min-h-[48px] px-7 py-3.5 rounded-full border border-black/15 dark:border-slate-700 bg-[#f5f5f7] dark:bg-slate-900 hover:bg-slate-200/70 dark:hover:bg-slate-800 text-[#1d1d1f] dark:text-white font-bold text-sm sm:text-base active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2"
            >
              <Home className="w-4 h-4 shrink-0" />
              <span>Voltar à Página Inicial</span>
            </Link>
          </div>

          <div className="pt-6 border-t border-black/10 dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
            <Link
              href="/modelos"
              className="p-4 rounded-2xl border border-black/10 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-[#0071e3]/40 transition-colors flex items-start gap-3"
            >
              <Layers className="w-4 h-4 text-[#0071e3] dark:text-cyan-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-[#1d1d1f] dark:text-white">Ver Modelos</p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                  Piso, Parede e Balcão em Router CNC.
                </p>
              </div>
            </Link>

            <Link
              href="/carrinho"
              className="p-4 rounded-2xl border border-black/10 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-[#0071e3]/40 transition-colors flex items-start gap-3"
            >
              <ShoppingCart className="w-4 h-4 text-[#0071e3] dark:text-cyan-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-[#1d1d1f] dark:text-white">Seu Carrinho</p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                  Revise montagens e calcule frete.
                </p>
              </div>
            </Link>

            <Link
              href="/cliente"
              className="p-4 rounded-2xl border border-black/10 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 hover:border-[#0071e3]/40 transition-colors flex items-start gap-3"
            >
              <User className="w-4 h-4 text-[#0071e3] dark:text-cyan-400 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-bold text-[#1d1d1f] dark:text-white">Área do Cliente</p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                  Acompanhe pedidos e pagamentos.
                </p>
              </div>
            </Link>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
