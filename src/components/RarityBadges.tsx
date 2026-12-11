import { Badge } from "~/components/ui/badge";

export function RarityBadges({
  rarities,
  max = 3,
}: {
  rarities: string[];
  max?: number;
}) {
  return (
    <div className="flex flex-wrap gap-1">
      {rarities.slice(0, max).map((r) => (
        <Badge key={r} variant="secondary" className="text-[11px]">
          {r}
        </Badge>
      ))}
      {rarities.length > max && (
        <Badge variant="outline" className="text-[11px]">
          +{rarities.length - max}
        </Badge>
      )}
    </div>
  );
}
