import * as exec from '@actions/exec'
import * as fs from 'fs/promises'
import * as path from 'path'
import type { StructuredPlanfile } from './planfile'
import { parsePlanfileJSON } from './planfile'

export type RenderedPlan = {
  createdResources?: Record<string, string>
  updatedResources?: Record<string, string>
  recreatedResources?: Record<string, string>
  deletedResources?: Record<string, string>
  ephemeralResources?: Record<string, string>
  importedCount?: number
}

export type ResourceCounts = {
  created: number
  updated: number
  recreated: number
  deleted: number
  ephemeral: number
  imported: number
}

export function summarize(plans: RenderedPlan[]): ResourceCounts {
  return plans.reduce<ResourceCounts>(
    (acc, plan) => ({
      created: acc.created + Object.keys(plan.createdResources ?? {}).length,
      updated: acc.updated + Object.keys(plan.updatedResources ?? {}).length,
      recreated: acc.recreated + Object.keys(plan.recreatedResources ?? {}).length,
      deleted: acc.deleted + Object.keys(plan.deletedResources ?? {}).length,
      ephemeral: acc.ephemeral + Object.keys(plan.ephemeralResources ?? {}).length,
      imported: acc.imported + (plan.importedCount ?? 0)
    }),
    { created: 0, updated: 0, recreated: 0, deleted: 0, ephemeral: 0, imported: 0 }
  )
}

export function summaryText(counts: ResourceCounts): string {
  return (
    `Resource Changes: ${counts.created} to create, ` +
    `${counts.updated} to update, ` +
    `${counts.recreated} to re-create, ` +
    `${counts.deleted} to delete, ` +
    `${counts.ephemeral} ephemeral, ` +
    `${counts.imported} to import.`
  )
}

export function planIsEmpty(plan: RenderedPlan): boolean {
  return (
    !plan.createdResources &&
    !plan.recreatedResources &&
    !plan.updatedResources &&
    !plan.deletedResources &&
    !plan.ephemeralResources
  )
}

export function plansAreEmpty(plans: RenderedPlan[]): boolean {
  return plans.every(planIsEmpty)
}

type ResourceContent = {
  reason?: string
  lines: string[]
}

const TERRAFORM_DIFF_INDENTATION = 4

function extractResourceContent(name: string, humanReadablePlan: string): ResourceContent {
  const lines = humanReadablePlan.split('\n')

  // In the plan, find the resource with the appropriate name
  const resourceHeaderIndex = lines.findIndex((line) => line.startsWith(`  # ${name}`))
  if (resourceHeaderIndex < 0) {
    throw Error(`Resource '${name}' is modified but cannot be found in human-readable plan.`)
  }
  let resourceLineIndex = lines
    .slice(resourceHeaderIndex)
    .findIndex((line) => line.match(/.*[+-~⇄] (resource|ephemeral)/))
  if (resourceLineIndex < 0) {
    throw Error(`Resource block cannot be found for resource '${name}'.`)
  }
  resourceLineIndex += resourceHeaderIndex

  // Then, we can find the end of the resource block by search for the line with the closing
  // bracket
  const closingLineIndex = lines.slice(resourceLineIndex).findIndex((line) => line === '    }')
  if (closingLineIndex < 0) {
    throw Error(`Resource '${name}' cannot be properly extracted from the human-readable plan.`)
  }

  // Eventually, we return the *contents* of the resource block along with a reason (if available)
  let reason: string | undefined
  if (resourceLineIndex - resourceHeaderIndex > 1) {
    const match = lines[resourceLineIndex - 1].match(/\((.*)\)/)
    if (match) {
      reason = match[1]
    }
  }
  const result = lines.slice(resourceLineIndex + 1, resourceLineIndex + closingLineIndex)
  return { reason, lines: result }
}

function formatResourceContent(content: ResourceContent): string {
  // Indentation should be 6 spaces so we can get rid of this in all lines.
  const aligned = content.lines.map((line) => line.slice(6))

  // If there are now any lines where we find a `+`, `-`, or `~` only after spaces, we move it to
  // the front.
  const diffSuitable = aligned.map((line) => {
    const matches = line.match(/^( +)([+-~])( .*)$/)
    if (matches?.length === 4 && matches[1].length === TERRAFORM_DIFF_INDENTATION) {
      return matches[2] + matches[1] + matches[3]
    }
    return line
  })

  // Finally, we need to replace all `~` with `!` if they are the first character
  const diffFinal = diffSuitable.map((line) => (line.startsWith('~') ? '!' + line.slice(1) : line))
  const formatted = '```diff\n' + diffFinal.join('\n') + '\n```'

  let result = formatted
  if (content.reason) {
    result = formatted + `\n\n_→ ${content.reason}_`
  }
  return result
}

function extractResources(
  names: string[],
  humanReadablePlan: string
): Record<string, string> | undefined {
  if (names.length === 0) {
    return undefined
  }
  return names.reduce(
    (acc, name) => {
      const content = extractResourceContent(name, humanReadablePlan)
      acc[name] = formatResourceContent(content)
      return acc
    },
    {} as Record<string, string>
  )
}

export function internalRenderPlan(
  structuredPlan: StructuredPlanfile,
  humanReadablePlan: string
): RenderedPlan {
  // If there are no changes, we do not need to build any sections
  if (
    structuredPlan.resource_changes === undefined ||
    structuredPlan.resource_changes.length === 0
  ) {
    return {}
  }

  // Partition changes for output formatting and extract resources
  const createdResources = structuredPlan.resource_changes
    .filter((r) => r.change.actions.toString() === ['create'].toString())
    .map((r) => r.address)
  const updatedResources = structuredPlan.resource_changes
    .filter((r) => r.change.actions.toString() === ['update'].toString())
    .map((r) => r.address)
  const recreatedResources = structuredPlan.resource_changes
    .filter(
      (r) =>
        r.change.actions.toString() === ['delete', 'create'].toString() ||
        r.change.actions.toString() === ['create', 'delete'].toString()
    )
    .map((r) => r.address)
  const deletedResources = structuredPlan.resource_changes
    .filter((r) => r.change.actions.toString() === ['delete'].toString())
    .map((r) => r.address)
  const ephemeralResources = structuredPlan.resource_changes
    .filter((r) => r.change.actions.toString() === ['open'].toString())
    .map((r) => r.address)
  const importedCount = structuredPlan.resource_changes.filter(
    (r) => r.change.importing !== undefined
  ).length

  return {
    createdResources: extractResources(createdResources, humanReadablePlan),
    updatedResources: extractResources(updatedResources, humanReadablePlan),
    recreatedResources: extractResources(recreatedResources, humanReadablePlan),
    deletedResources: extractResources(deletedResources, humanReadablePlan),
    ephemeralResources: extractResources(ephemeralResources, humanReadablePlan),
    importedCount: importedCount > 0 ? importedCount : undefined
  }
}

function parseTerraformPlan(json: string, humanReadablePlan: string): RenderedPlan[] {
  const jsonStart = json.indexOf('{')
  if (jsonStart === -1) throw new Error('No JSON found in planfile output')
  const structuredPlanfile = parsePlanfileJSON(JSON.parse(json.slice(jsonStart)))
  return [internalRenderPlan(structuredPlanfile, humanReadablePlan)]
}

function parseTerragruntPlans(json: string, humanReadablePlan: string): RenderedPlan[] {
  return json
    .split('\n')
    .filter((plan) => plan !== '')
    .map((plan) => parsePlanfileJSON(JSON.parse(plan)))
    .map((structuredPlanfile) => internalRenderPlan(structuredPlanfile, humanReadablePlan))
}

/**
 * Renders a plan from the output of `show -json` and `show -no-color`. The JSON is either one
 * document (Terraform) or newline-delimited documents (Terragrunt `--all`).
 */
export function renderPlanOutputs(json: string, humanReadablePlan: string): RenderedPlan[] {
  try {
    return parseTerraformPlan(json, humanReadablePlan)
  } catch (error) {
    if (error instanceof SyntaxError) {
      // if there is a SyntaxError while parsing JSON, there is a high chance that
      // we are dealing with an ndjson generated by terragrunt --all command
      return parseTerragruntPlans(json, humanReadablePlan)
    }
    throw error
  }
}

export async function renderPlan({
  planfile,
  terraformCommand,
  workingDirectory
}: {
  planfile: string
  terraformCommand: string
  workingDirectory: string
}): Promise<RenderedPlan[]> {
  const options = {
    cwd: workingDirectory,
    silent: true
  }
  const humanReadablePlan = await exec
    .getExecOutput(terraformCommand, ['show', '-no-color', planfile], options)
    .then((output) => output.stdout)
  const json = await exec
    .getExecOutput(terraformCommand, ['show', '-json', planfile], options)
    .then((output) => output.stdout)
  return renderPlanOutputs(json, humanReadablePlan)
}

/**
 * Renders a plan from files that hold the output of `show -json` and `show -no-color`, so the
 * job that comments needs neither the binary planfile nor an initialized working directory.
 */
export async function renderPlanFiles({
  planJson,
  planText,
  workingDirectory
}: {
  planJson: string
  planText: string
  workingDirectory: string
}): Promise<RenderedPlan[]> {
  const [json, humanReadablePlan] = await Promise.all([
    fs.readFile(path.resolve(workingDirectory, planJson), 'utf-8'),
    fs.readFile(path.resolve(workingDirectory, planText), 'utf-8')
  ])
  return renderPlanOutputs(json, humanReadablePlan)
}
