"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Input } from "@/shared/components/design-system/input";
import { encounterService } from "@/lib/services/encounter.service";
import { useDebounce } from "@/shared/utils/use-debounce";
import { cn } from "@/lib/utils";
import { Search } from "lucide-react";

export interface Icd10Option {
  id: string;
  code: string;
  description: string;
}

export interface Icd10SearchProps {
  options: Icd10Option[];
  /** Dipanggil saat dokter memilih satu diagnosis (mis. Enter atau klik). */
  onSelect: (id: string, option?: Icd10Option) => void;
  disabled?: boolean;
  /** Jumlah saran maksimum yang ditampilkan sekaligus. */
  max?: number;
  label?: string;
  /** Aktifkan pencarian live ke GET /clinic/icd10/search?keyword= (default: true). */
  remoteSearch?: boolean;
}

export function Icd10Search({
  options,
  onSelect,
  disabled = false,
  max = 12,
  label = "Cari diagnosis ICD-10",
  remoteSearch = true,
}: Icd10SearchProps) {
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebounce(query, 250);
  const [remoteState, setRemoteState] = useState<{
    keyword: string;
    items: Icd10Option[];
    loading: boolean;
  }>({ keyword: "", items: [], loading: false });
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const listId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const kw = debouncedQuery.trim();

  useEffect(() => {
    if (!remoteSearch || kw.length < 2) return;
    let alive = true;
    const timer = setTimeout(() => {
      if (!alive) return;
      setRemoteState({ keyword: kw, items: [], loading: true });
      void encounterService
        .searchIcd10(kw)
        .then((rows) => {
          if (!alive) return;
          setRemoteState({
            keyword: kw,
            items: (rows ?? []).map((r) => ({
              id: r.id ?? r.code,
              code: r.code,
              description: r.description ?? r.name ?? r.code,
            })),
            loading: false,
          });
        })
        .catch(() => {
          if (alive) setRemoteState({ keyword: kw, items: [], loading: false });
        });
    }, 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [kw, remoteSearch]);

  const remoteOptions = useMemo(
    () => (remoteSearch && kw.length >= 2 && remoteState.keyword === kw ? remoteState.items : []),
    [remoteSearch, kw, remoteState]
  );
  const searching =
    remoteSearch && kw.length >= 2 && remoteState.keyword === kw && remoteState.loading;

  const needle = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!needle) return [];
    const seenCodes = new Set<string>();
    const combined: Icd10Option[] = [];
    for (const o of [...remoteOptions, ...options]) {
      const codeKey = o.code.toUpperCase();
      if (seenCodes.has(codeKey)) continue;
      if (
        o.code.toLowerCase().includes(needle) ||
        o.description.toLowerCase().includes(needle)
      ) {
        seenCodes.add(codeKey);
        combined.push(o);
      }
      if (combined.length >= max) break;
    }
    return combined;
  }, [needle, remoteOptions, options, max]);

  const optionId = (id: string) => `${listId}-opt-${id}`;

  const selectOption = (option: Icd10Option | undefined) => {
    if (!option) return;
    onSelect(option.id, option);
    setQuery("");
    setRemoteState({ keyword: "", items: [], loading: false });
    setOpen(false);
    setActiveIndex(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (matches.length === 0) return;
      setOpen(true);
      setActiveIndex((prev) => {
        if (e.key === "ArrowDown") return (prev + 1) % matches.length;
        return (prev - 1 + matches.length) % matches.length;
      });
      return;
    }
    if (e.key === "Enter") {
      if (open && matches.length > 0) {
        e.preventDefault();
        selectOption(matches[Math.min(activeIndex, matches.length - 1)]);
        inputRef.current?.focus();
      }
      return;
    }
    if (e.key === "Escape") {
      setQuery("");
      setOpen(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="block text-sm font-medium text-text-secondary">
        {label}
      </label>
      <Input
        ref={inputRef}
        id={inputId}
        role="combobox"
        aria-expanded={open && matches.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={
          open && matches[activeIndex] ? optionId(matches[activeIndex].id) : undefined
        }
        placeholder="Ketik kode atau nama diagnosis (mis. J06 / E11 / hipertensi)"
        value={query}
        disabled={disabled}
        leftIcon={<Search />}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActiveIndex(0);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => setOpen(false)}
      />

      {open && needle.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Saran diagnosis ICD-10"
          className="max-h-56 overflow-y-auto rounded-xl border border-border bg-card p-1 shadow-sm"
        >
          {searching && matches.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted-foreground" role="presentation">
              Mencari di katalog ICD-10 backend...
            </li>
          ) : matches.length === 0 ? (
            <li className="px-3 py-2 text-sm text-muted-foreground" role="presentation">
              Tidak ada diagnosis yang cocok.
            </li>
          ) : (
            matches.map((option, index) => (
              <li
                key={option.id}
                id={optionId(option.id)}
                role="option"
                aria-selected={index === activeIndex}
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm",
                  index === activeIndex ? "bg-primary-50 text-primary-700" : "text-text-secondary"
                )}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectOption(option);
                  inputRef.current?.focus();
                }}
              >
                <span className="font-mono text-xs font-semibold">{option.code}</span>
                <span className="min-w-0 truncate">{option.description}</span>
              </li>
            ))
          )}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        Ketik minimal 2 karakter untuk pencarian live katalog ICD-10, ↑/↓ untuk memilih, Enter untuk menambahkan.
      </p>
    </div>
  );
}
