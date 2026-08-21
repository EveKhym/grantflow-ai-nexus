import { Moon, Sun, Contrast, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { THEMES, useTheme, type Theme } from "@/contexts/ThemeContext";

const ICONS: Record<Theme, typeof Sun> = { light: Sun, dark: Moon, slate: Contrast };

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  const Icon = ICONS[theme];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={className} aria-label="Change display mode">
          <Icon className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>Display mode</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {THEMES.map((t) => {
          const ItemIcon = ICONS[t.value];
          return (
            <DropdownMenuItem key={t.value} onClick={() => setTheme(t.value)} className="gap-2 items-start">
              <ItemIcon className="h-4 w-4 mt-0.5 shrink-0" />
              <span className="flex-1">
                <span className="block text-sm">{t.label}</span>
                <span className="block text-xs text-muted-foreground">{t.description}</span>
              </span>
              {theme === t.value && <Check className="h-4 w-4 text-primary shrink-0" />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
