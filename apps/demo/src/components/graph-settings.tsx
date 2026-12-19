/**
 * GraphSettings — the graph's controls in a popover, opened by an icon button at the card's top
 * right. The panel itself is the package's `GraphControls`; the popover is the app's.
 */
import { Settings2 } from 'lucide-react'
import { Button } from 'basalt-ui/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from 'basalt-ui/ui/popover'
import { GraphControls } from 'basalt-ui-obsidian'
import type { GraphControlsProps } from 'basalt-ui-obsidian'
import classes from './graph-frame.module.css'

export function GraphSettings(props: GraphControlsProps) {
  return (
    <div className={classes.settings}>
      <Popover>
        <PopoverTrigger
          render={
            <Button variant="secondary" size="sm" shape="icon" aria-label="Graph settings">
              <Settings2 />
            </Button>
          }
        />
        <PopoverContent aria-label="Graph settings" align="end">
          <GraphControls {...props} />
        </PopoverContent>
      </Popover>
    </div>
  )
}
