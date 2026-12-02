import { ReactNode } from 'react';
import { formationSlots } from '../domain/formation';
import { Slot } from '../domain/types';

/** Feldansicht: Sturm oben, Abwehr unten, Torwart ganz unten. */
export function FieldView({
  formation,
  renderSlot,
}: {
  formation: string;
  renderSlot: (slot: Slot) => ReactNode;
}) {
  const slots = formationSlots(formation);
  const rows = new Map<number, Slot[]>();
  for (const s of slots) rows.set(s.row, [...(rows.get(s.row) ?? []), s]);
  const order = [...rows.keys()].sort((a, b) => b - a); // vorne zuerst, TW (-1) zuletzt
  return (
    <div className="pitch">
      {order.map((r) => (
        <div className="pitch-row" key={r}>
          {rows.get(r)!.map((s) => (
            <div className="pitch-cell" key={s.id}>
              {renderSlot(s)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
