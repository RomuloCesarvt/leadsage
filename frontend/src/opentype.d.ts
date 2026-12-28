/** O pacote não traz tipos; aqui só o que o criador de logos usa. */
declare module 'opentype.js' {
  export type Caixa = { x1: number; y1: number; x2: number; y2: number };
  export type Opcoes = { kerning?: boolean; letterSpacing?: number };
  export interface Path { toPathData(casas?: number): string; getBoundingBox(): Caixa }
  export interface Font {
    getPath(texto: string, x: number, y: number, corpo: number, opcoes?: Opcoes): Path;
    getAdvanceWidth(texto: string, corpo: number, opcoes?: Opcoes): number;
  }
  export function parse(dados: ArrayBuffer): Font;
}
