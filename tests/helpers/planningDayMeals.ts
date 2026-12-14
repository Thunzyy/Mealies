import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

interface DayMealsModule<Props, Node> { default: (props: Props) => Node }

const source = ts.transpileModule(readFileSync('src/components/PlanningDayMeals.tsx', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

/** Exercise the real shared rows inside both screen harnesses. */
export function planningDayMealsRenderer<Props, Node>(dependencies: Map<string, unknown>): (props: Props) => Node {
  const exports = {};
  vm.runInNewContext(source, { exports, require: (id: string) => {
    // Norish's pill and pick mark render as plain elements: the harnesses read the pill's label, onPress and disabled props.
    const dependency = dependencies.get(id) ?? dependencies.get(id.replace(/^\.\//, '../components/'))
      ?? (id === './norish/PillButton' ? { PillButton: 'PillButton' } : id === './norish/Checkmark' ? { Checkmark: 'Checkmark' } : undefined);
    assert.ok(dependency, `Unexpected day-card dependency: ${id}`);
    return dependency;
  } });
  // SAFETY: the transpiled component above exports the JSX renderer.
  return (exports as DayMealsModule<Props, Node>).default;
}
