"""Construtores das mensagens A2UI v1.0 (agente -> renderer).

O protocolo tem poucas mensagens. Aqui usamos três:
- createSurface: abre uma "superfície" (uma área de UI) com componentes e dados iniciais
- updateComponents: troca ou acrescenta componentes de uma superfície
- updateDataModel: troca só os DADOS; os componentes ligados por {"@path": ...} se atualizam sozinhos
E o caminho de volta (renderer -> agente) é a mensagem `action`, disparada por um botão.

Especificação: https://a2ui.org/specification/v1.0-a2ui/
"""

from __future__ import annotations

VERSAO = "1.0"

# Catálogo = lista de componentes que o agente PODE usar. O front registra este mesmo id.
# É o catálogo básico do A2UI acrescido de dois componentes nossos (gráficos).
CATALOGO = "https://inteli.edu.br/admtech/m08/catalogo/v1"


def criar_superficie(surface_id: str, componentes: list[dict], dados: dict | None = None) -> dict:
    corpo = {"surfaceId": surface_id, "catalogId": CATALOGO, "components": componentes}
    if dados is not None:
        corpo["dataModel"] = dados
    return {"version": VERSAO, "createSurface": corpo}


def atualizar_componentes(surface_id: str, componentes: list[dict]) -> dict:
    return {"version": VERSAO, "updateComponents": {"surfaceId": surface_id, "components": componentes}}


def atualizar_dados(surface_id: str, valor, caminho: str = "/") -> dict:
    return {"version": VERSAO, "updateDataModel": {"surfaceId": surface_id, "path": caminho, "value": valor}}


def apagar_superficie(surface_id: str) -> dict:
    return {"version": VERSAO, "deleteSurface": {"surfaceId": surface_id}}


# Atalhos para escrever componentes com menos ruído
def ligar(caminho: str) -> dict:
    """Ligação com o modelo de dados (JSON Pointer)."""
    return {"@path": caminho}


def texto(id_: str, conteudo, variante: str = "body") -> dict:
    return {"id": id_, "component": "Text", "text": conteudo, "variant": variante}


def coluna(id_: str, filhos: list[str], **extra) -> dict:
    return {"id": id_, "component": "Column", "children": filhos, **extra}


def linha(id_: str, filhos: list[str], **extra) -> dict:
    return {"id": id_, "component": "Row", "children": filhos, **extra}


def cartao(id_: str, filho: str) -> dict:
    return {"id": id_, "component": "Card", "child": filho}


def botao_evento(id_: str, rotulo_id: str, evento: str, contexto: dict | None = None,
                 variante: str = "default", mensagem: str | None = None, **extra) -> dict:
    """Botão que manda uma `action` para o agente (volta ao servidor)."""
    ev = {"name": evento, "context": contexto or {}}
    if mensagem:
        ev["userMessage"] = mensagem
    return {"id": id_, "component": "Button", "child": rotulo_id, "variant": variante,
            "action": {"event": ev}, **extra}


def botao_local(id_: str, rotulo_id: str, funcao: str, args: dict, variante: str = "borderless") -> dict:
    """Botão que roda uma função NO NAVEGADOR (não fala com o agente)."""
    return {"id": id_, "component": "Button", "child": rotulo_id, "variant": variante,
            "action": {"functionCall": {"@call": funcao, "args": args}}}
