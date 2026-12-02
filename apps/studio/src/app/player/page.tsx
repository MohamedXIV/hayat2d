import type { Metadata } from 'next';
import { EmbeddablePlayer } from '../../components/EmbeddablePlayer';

export const metadata: Metadata = {
  title: 'Hayat2D Web Player — Live Interactive 2D Rig Runtime',
  description:
    'Lightweight interactive WebGL2 runtime player powered directly by the Hayat2D Rust/WASM engine.',
};

export default function PlayerPage() {
  return <EmbeddablePlayer />;
}
