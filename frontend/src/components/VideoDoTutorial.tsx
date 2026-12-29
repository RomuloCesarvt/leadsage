import React, { useState } from 'react';
import { Play } from 'lucide-react';
import { duracaoDoVideo, videoDoTutorial } from '../data/tutoriais';

/** O vídeo narrado de um tutorial. Só a capa carrega com a tela; o vídeo é baixado quando a pessoa aperta o play. */
export const VideoDoTutorial: React.FC<{ id: string; titulo: string }> = ({ id, titulo }) => {
  const [tocando, setTocando] = useState(false);
  const [erro, setErro] = useState(false);
  const { video, capa, legenda } = videoDoTutorial(id);
  if (erro) return <p className="text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">Não foi possível abrir o vídeo agora. Siga o passo a passo abaixo.</p>;
  return (
    <div className="relative w-full max-w-3xl aspect-video rounded-2xl overflow-hidden bg-slate-900 border border-slate-200">
      {tocando ? (
        <video src={video} poster={capa} controls autoPlay playsInline onError={() => setErro(true)} aria-label={`Vídeo: ${titulo}`} className="w-full h-full">
          <track kind="captions" src={legenda} srcLang="pt-BR" label="Português" />
        </video>
      ) : (
        <button type="button" onClick={() => setTocando(true)} aria-label={`Assistir ao vídeo: ${titulo}, ${duracaoDoVideo(id)}`} className="group absolute inset-0 w-full h-full">
          <img src={capa} alt="" loading="lazy" className="w-full h-full object-cover" />
          <span className="absolute right-3 top-3 sm:top-auto sm:right-6 sm:bottom-6 h-11 sm:h-12 pl-4 pr-5 rounded-full bg-amber-400 group-hover:bg-amber-300 text-slate-900 text-sm font-bold flex items-center gap-2 transition-colors">
            <Play className="w-5 h-5 fill-current" /> Assistir
          </span>
        </button>
      )}
    </div>
  );
};
