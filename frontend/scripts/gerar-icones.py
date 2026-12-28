# -*- coding: utf-8 -*-
"""Gera os icones do app a partir da marca do LeadSage.

Loja e navegador pedem PNG em varios tamanhos, e o icone "maskable" do
Android e recortado em circulo, losango ou squircle conforme o aparelho —
desenho que encosta na borda perde pedaco. Por isso o maskable sai menor,
dentro da zona segura, sobre fundo solido.

O desenho e o mesmo de src/lib/marca.ts: a coruja em forma de pino, branca
sobre o azul-marinho. Se a marca mudar la, rode este script de novo:

    cd frontend && python scripts/gerar-icones.py
"""
import os
from PIL import Image, ImageDraw

MARINHO, AMBAR, BRANCO = (11, 47, 107, 255), (255, 185, 61, 255), (255, 255, 255, 255)
ESCALA = 6  # desenha grande e reduz: bordas suaves

CORPO = [(19, 8), (29, 15), (39, 17), (50, 17), (61, 17), (71, 15), (81, 8), (87, 20), (89, 32), (89, 44), (89, 68), (67, 86), (50, 98),
         (33, 86), (11, 68), (11, 44), (11, 32), (13, 20), (19, 8)]
BICO = [(50, 54), (57.5, 62), (50, 74), (42.5, 62)]


def curva(pontos, passos=60):
    saida = []
    for k in range(0, len(pontos) - 1, 3):
        a, b, c, d = pontos[k:k + 4]
        for i in range(passos):
            t = i / passos
            u = 1 - t
            saida.append(tuple(u ** 3 * a[e] + 3 * u * u * t * b[e] + 3 * u * t * t * c[e] + t ** 3 * d[e] for e in (0, 1)))
    return saida


def desenhar_marca(lado: int, ocupacao: float, canto: float = 0.0) -> Image.Image:
    """A coruja ocupando `ocupacao` do quadrado; `canto` arredonda a placa (0 = placa inteira, quem recorta e o aparelho)."""
    n = lado * ESCALA
    tela = Image.new("RGBA", (n, n), (*MARINHO[:3], 0))
    d = ImageDraw.Draw(tela)
    d.rounded_rectangle([0, 0, n - 1, n - 1], radius=n * canto, fill=MARINHO)
    u = n * ocupacao / 90
    p = lambda x, y: (n / 2 + (x - 50) * u, n / 2 + (y - 53) * u)
    bola = lambda x, y, r, cor: d.ellipse([p(x - r, y - r), p(x + r, y + r)], fill=cor)
    d.polygon([p(*q) for q in curva(CORPO)], fill=BRANCO)
    for x, pupila in ((33, 35), (67, 65)):
        bola(x, 43, 15, MARINHO)
        bola(pupila, 43, 6.5, BRANCO)
    d.polygon([p(*q) for q in BICO], fill=AMBAR)
    return tela.resize((lado, lado), Image.LANCZOS)


def main() -> None:
    destino = "public"
    saidas = [
        ("icon-192.png", 192, 0.66, 0.22),
        ("icon-512.png", 512, 0.66, 0.22),
        ("icon-1024.png", 1024, 0.66, 0.0),            # loja: sem transparencia
        ("icon-maskable-512.png", 512, 0.54, 0.0),     # Android recorta a seu gosto: desenho recuado
        ("apple-touch-icon.png", 180, 0.66, 0.0),      # iOS arredonda sozinho e nao respeita transparencia
    ]
    for nome, lado, ocupacao, canto in saidas:
        img = desenhar_marca(lado, ocupacao, canto)
        if not canto:
            img = img.convert("RGB")
        caminho = os.path.join(destino, nome)
        img.save(caminho, "PNG", optimize=True)
        print(f"  {caminho}  {lado}x{lado}  {os.path.getsize(caminho) // 1024} KB")


if __name__ == "__main__":
    main()
