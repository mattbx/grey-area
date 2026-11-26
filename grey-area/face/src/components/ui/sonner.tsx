import { Toaster as Sonner, type ToasterProps } from "sonner"

// Grey Area: the page is always dark (index.html's class="dark"), so the theme is fixed here
// rather than read from next-themes as in shadcn's original
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="dark"
      className="toaster group"
      // no icons at all: the page is minimal and keeps colour for the link dot, so a toast is
      // its title and detail (a null icon is how Sonner leaves one out)
      icons={{ success: null, info: null, warning: null, error: null, loading: null }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
