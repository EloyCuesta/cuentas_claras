import type { ISODate } from '#shared/common/types.ts'
import type { Category, FinanceData, Movement, RecurringRule } from '#shared/finance/types.ts'
import type { MetaKey } from '#shared/finance/meta.ts'
import type { SaveRecurringOptions } from '#shared/finance/types.ts'
import type { FinanceRepository, MoveInput, ProductRename, PurchaseUpdate, PurchaseInput, PurchaseRepository, PurchaseResult } from './FinanceRepository.ts'
import { apiRequest as request, segment } from '../../api/client.ts'
import type { Space } from '../../api/space.ts'

/**
 * FinanceRepository que guarda en la base de datos MySQL del servidor a través
 * de la API REST. Es el mismo contrato que usaba la app con IndexedDB: la
 * interfaz no cambia. Cada método es una petición, y el servidor la ejecuta
 * entera en una transacción.
 */
export class ApiFinanceRepository implements FinanceRepository, PurchaseRepository {
  /** El espacio de todas sus peticiones; sin él, el abierto en la pestaña cuando se hace cada una. */
  private readonly space: Space | undefined

  constructor(space?: Space) {
    this.space = space
  }

  private apiRequest<T>(method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown): Promise<T> {
    return request<T>(method, path, body, { space: this.space })
  }

  updatePurchase(id: string, input: PurchaseUpdate): Promise<Movement> {
    return this.apiRequest('PUT', '/compras/' + encodeURIComponent(id), input)
  }

  async renameProduct(input: ProductRename): Promise<Movement[]> {
    const { movements } = await this.apiRequest<{ movements: Movement[] }>('POST', '/compras/alias', input)
    return movements
  }

  confirmPurchase(input: PurchaseInput): Promise<PurchaseResult> {
    return this.apiRequest('POST', '/compras', input)
  }

  async moveMovement(id: string, input: MoveInput): Promise<void> {
    await this.apiRequest('POST', `/movements/${segment(id)}/space`, input)
  }

  loadAll(): Promise<FinanceData> {
    return this.apiRequest('GET', '/data')
  }

  async saveMovement(movement: Movement): Promise<void> {
    await this.apiRequest('PUT', `/movements/${segment(movement.id)}`, movement)
  }

  async deleteMovement(id: string): Promise<void> {
    await this.apiRequest('DELETE', `/movements/${segment(id)}`)
  }

  async saveCategory(category: Category): Promise<void> {
    await this.apiRequest('PUT', `/categories/${segment(category.id)}`, category)
  }

  async deleteCategory(id: string, replacementId: string | null): Promise<void> {
    const query = replacementId ? `?replacementId=${segment(replacementId)}` : ''
    await this.apiRequest('DELETE', `/categories/${segment(id)}${query}`)
  }

  async saveRecurring(rule: RecurringRule, options: SaveRecurringOptions): Promise<number> {
    const { created } = await this.apiRequest<{ created: number }>('PUT', `/recurring/${segment(rule.id)}`, {
      rule,
      horizon: options.horizon,
      markPaidBefore: options.markPaidBefore ?? null,
    })
    return created
  }

  async deleteRecurring(id: string): Promise<void> {
    await this.apiRequest('DELETE', `/recurring/${segment(id)}`)
  }

  async generateOccurrences(horizon: ISODate): Promise<number> {
    const { created } = await this.apiRequest<{ created: number }>('POST', '/occurrences/generate', { horizon })
    return created
  }

  async replaceAll(data: FinanceData): Promise<void> {
    await this.apiRequest('PUT', '/data', data)
  }

  async getMeta(key: MetaKey): Promise<string | null> {
    const { value } = await this.apiRequest<{ value: string | null }>('GET', `/meta/${segment(key)}`)
    return value
  }

  async setMeta(key: MetaKey, value: string): Promise<void> {
    await this.apiRequest('PUT', `/meta/${segment(key)}`, { value })
  }

  /** Pasa al servidor los datos que había en el navegador. Falla (409) si el servidor ya tiene datos. */
  importBrowserData(data: FinanceData, lastBackupAt: string | null): Promise<{ movements: number; recurring: number }> {
    return this.apiRequest('POST', '/import', { data, lastBackupAt })
  }
}
