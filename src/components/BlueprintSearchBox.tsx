import { IconSearch } from "@tabler/icons-react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { searchBlueprintsFn } from "~/lib/api/cards";
import type { BlueprintSearchResult } from "~/server/collection";

interface BlueprintSearchBoxProps {
  initialQuery?: string;
  placeholder?: string;
  queryKeyPrefix?: string;
  onSelect: (blueprint: BlueprintSearchResult) => void;
}

export function BlueprintSearchBox({
  initialQuery = "",
  placeholder = "Search by card name or collector number...",
  queryKeyPrefix = "blueprints-search",
  onSelect,
}: BlueprintSearchBoxProps) {
  const [searchTerm, setSearchTerm] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery.trim());

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(searchTerm.trim()), 200);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const blueprintQuery = useQuery({
    queryKey: [queryKeyPrefix, debouncedQuery],
    enabled: debouncedQuery.length >= 1,
    queryFn: () =>
      searchBlueprintsFn({ data: { q: debouncedQuery, limit: 15 } }),
  });

  return (
    <div className="flex flex-col gap-1.5">
      <div className="relative">
        <IconSearch className="size-4 text-muted-foreground pointer-events-none absolute left-2.5 top-2" />
        <Input
          type="text"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder={placeholder}
          className="pl-8"
        />
      </div>

      {blueprintQuery.data && blueprintQuery.data.length > 0 && (
        <div className="max-h-56 overflow-y-auto border border-border bg-popover divide-y divide-border">
          {blueprintQuery.data.map((bp) => (
            <Button
              key={bp.id}
              type="button"
              variant="ghost"
              onClick={() => {
                onSelect(bp);
                setSearchTerm("");
              }}
              className="w-full h-auto justify-start rounded-none px-3 py-2 text-left font-sans font-normal"
            >
              {bp.imageUrl && (
                <img
                  src={bp.imageUrl}
                  alt={bp.nameEn}
                  className="h-9 w-6 border border-border object-cover shrink-0"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-heading font-bold truncate">{bp.nameEn}</div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground truncate">
                  <span className="num">
                    {bp.expansionCode.toUpperCase()}-{bp.collectorNumber}
                  </span>
                  <span>{bp.rarity || "N/A"}</span>
                  <span className="truncate">{bp.expansionName}</span>
                </div>
              </div>
            </Button>
          ))}
        </div>
      )}

      {blueprintQuery.data &&
        blueprintQuery.data.length === 0 &&
        debouncedQuery.length >= 1 && (
          <p className="px-2 py-1 text-xs text-muted-foreground">
            No matching blueprints.
          </p>
        )}
    </div>
  );
}
