import { supabaseAdmin } from "../supabase";

/**
 * Registro de eventos de seguridad (tabla security_events).
 *
 * Escribe solo via la RPC security_event_record (service_role): la base valida
 * el evento contra el catalogo y filtra claves sensibles de metadata.
 * Nunca interrumpe el request: si no se puede registrar, deja una linea
 * [security_event_lost] en el log.
 *
 * Nunca pasar en metadata: secretos, API keys completas, firmas, tokens ni
 * headers de autorizacion.
 */

export type SecurityEventInput = {
  action: string;
  outcome?: "success" | "failure" | "denied";
  actorType?: "user" | "staff" | "service" | "anonymous" | "system" | "unknown";
  actorId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  targetUserId?: string | null;
  tenantId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  source: string;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
};

const RETRIES = 2;

export async function recordSecurityEvent(event: SecurityEventInput): Promise<void> {
  const params = {
    p_action: event.action,
    p_outcome: event.outcome ?? "success",
    p_actor_type: event.actorType ?? null,
    p_actor_id: event.actorId ?? null,
    p_target_type: event.targetType ?? null,
    p_target_id: event.targetId ?? null,
    p_target_user_id: event.targetUserId ?? null,
    p_tenant_id: event.tenantId ?? null,
    p_ip: event.ip ?? null,
    p_user_agent: event.userAgent ?? null,
    p_source: event.source,
    p_request_id: event.requestId ?? null,
    p_metadata: event.metadata ?? {},
  };
  let lastError = "";
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try {
      const { error } = await supabaseAdmin.rpc("security_event_record", params);
      if (!error) return;
      lastError = error.message;
      // Error de validacion (evento desconocido, etc.): reintentar no sirve.
      if (error.code === "22023") break;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  console.error(`[security_event_lost] action=${event.action} source=${event.source} error=${lastError}`);
}

/**
 * Limita eventos repetidos (fuerza bruta): deja pasar el primero de cada clave
 * por ventana y cuenta los demas. Al abrir la ventana siguiente devuelve
 * cuantos se suprimieron en la anterior, para registrarlos en metadata.
 * En memoria y por instancia: suficiente para no inundar la tabla.
 */
export class EventThrottle {
  private readonly windows = new Map<string, { startedAt: number; suppressed: number }>();

  constructor(
    private readonly windowMs = 60_000,
    private readonly maxKeys = 10_000,
  ) {}

  /** null = suprimir; numero = registrar (suprimidos en la ventana anterior). */
  take(key: string, now = Date.now()): number | null {
    const current = this.windows.get(key);
    if (current && now - current.startedAt < this.windowMs) {
      current.suppressed++;
      return null;
    }
    if (!current && this.windows.size >= this.maxKeys) this.prune(now);
    this.windows.set(key, { startedAt: now, suppressed: 0 });
    return current?.suppressed ?? 0;
  }

  private prune(now: number) {
    for (const [key, w] of this.windows) {
      if (now - w.startedAt >= this.windowMs) this.windows.delete(key);
    }
    // Ataque distribuido con muchas IPs: se descarta lo mas viejo.
    while (this.windows.size >= this.maxKeys) {
      const oldest = this.windows.keys().next().value;
      if (oldest === undefined) break;
      this.windows.delete(oldest);
    }
  }
}
