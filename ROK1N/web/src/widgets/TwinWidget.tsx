// Command-Center-Kachel: kompakter Hybrid-Zwilling (echte LED-Farben + gemessene Temperaturen), ein Klick öffnet Thermal Vision.
import { TwinVision } from '../views/TwinVision';
import { useTwinParts } from '../views/Thermal';
import { Hud } from '../components/Hud';
import { navigate } from '../lib/router';
import type { WidgetProps } from './registry';

export function TwinWidget({ w, h }: WidgetProps) {
  const { scene } = useTwinParts();
  const measured = scene.parts.filter(p => p.measured).length;
  return (
    <Hud title="Digitaler Zwilling" code={`${measured} GEMESSEN`}>
      <div className="tw-widget" onDoubleClick={() => navigate('/thermal')} title="Doppelklick öffnet Thermal Vision">
        <TwinVision parts={scene.parts} fans={scene.twinFans} mode="hybrid" labels={w >= 12 && h >= 9} airflow={false} selected={null} onSelect={() => undefined} view="cinematic" />
      </div>
    </Hud>
  );
}
