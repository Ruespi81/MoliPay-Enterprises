import { supabaseAdmin } from "../supabase";
import { normalizeToMethodId } from "./link-resolver";

/**
 * Resolucion del metodo de pago de un cobro (compartida por `/payments` y
 * `/simulate`).
 *
 * Dos caminos:
 *   (a) `banderaId`: UUID de `comercio_banderas`, validado contra los metodos
 *       habilitados del link.
 *   (b) `method` (legado): `metodo_key` en texto; se busca la bandera activa del
 *       comercio y tambien se valida contra los habilitados.
 */
export type MetodoResuelto =
  | { ok: true; banderaId: string; methodKey: string | null }
  | { ok: false; httpStatus: 400 | 409; status: "missing_method" | "method_not_enabled"; message: string; debug: Record<string, unknown> };

// `resolveLink` garantiza un comercio; el tipo del link lo declara opcional.
type LinkParaMetodo = { linkId: string; comercioId: string | null; metodosHabilitados: string[] };

const NO_DISPONIBLE = "Ese metodo de pago no esta disponible para este link";

export async function resolverMetodoDeCobro(
  link: LinkParaMetodo,
  pedido: { banderaId?: string; method?: string },
): Promise<MetodoResuelto> {
  if (pedido.banderaId) {
    const banderaId = pedido.banderaId;
    if (!link.metodosHabilitados.includes(banderaId)) {
      return {
        ok: false,
        httpStatus: 409,
        status: "method_not_enabled",
        message: NO_DISPONIBLE,
        debug: {
          banderaIdSolicitado: banderaId,
          metodosHabilitadosParaElLink: link.metodosHabilitados,
          comercioId: link.comercioId,
          linkId: link.linkId,
        },
      };
    }
    const { data } = await supabaseAdmin
      .from("comercio_banderas")
      .select("metodo_key, bandera")
      .eq("id", banderaId)
      .eq("comercio_id", link.comercioId as string)
      .single();
    // Payway no recibe el metodo_key: solo sirve para llegar al payment_method_id
    // numerico. Las filas viejas no lo tienen cargado, asi que se deduce del
    // nombre de la bandera. El cobro se asienta por bandera_id, de modo que la
    // RPC no depende de este valor.
    const methodKey = data?.metodo_key ?? (data?.bandera ? normalizeToMethodId(data.bandera) : null);
    return { ok: true, banderaId, methodKey };
  }

  if (pedido.method) {
    const { data } = await supabaseAdmin
      .from("comercio_banderas")
      .select("id, metodo_key")
      .eq("comercio_id", link.comercioId as string)
      .eq("metodo_key", pedido.method)
      .eq("estado", "Activo")
      .maybeSingle();
    if (!data || !link.metodosHabilitados.includes(data.id)) {
      return {
        ok: false,
        httpStatus: 409,
        status: "method_not_enabled",
        message: NO_DISPONIBLE,
        debug: {
          metodoSolicitado: pedido.method,
          metodosHabilitadosParaElLink: link.metodosHabilitados,
          comercioId: link.comercioId,
          linkId: link.linkId,
        },
      };
    }
    return { ok: true, banderaId: data.id, methodKey: pedido.method };
  }

  return { ok: false, httpStatus: 400, status: "missing_method", message: "Se requiere banderaId o method", debug: {} };
}
