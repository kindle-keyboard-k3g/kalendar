# Kindle Kalendar

**Kindle de parede: informações e porta-retratos em e-ink.**

Kindle Kalendar transforma um Kindle antigo em um display de parede que mostra informações úteis no dia a dia e, quando não há nada urgente, vira um porta-retratos digital. Ele roda só com bateria, sem tomada, e é configurado por um painel web.

![Conceito de widget de agenda no formato 2×1, em tons de cinza](docs/estudos/originais/04-agenda-2x1.png)

*Imagem conceito, não é captura do aparelho.*

## Por que usar

- **Informação sem tela brilhante.** Agenda, aniversários, previsão do tempo, avisos e listas ficam legíveis a distância e não cansam a vista.
- **Porta-retratos automático.** Fotos em tela cheia, com widgets translúcidos sobre áreas livres. A troca dos widgets é independente da troca das fotos.
- **Só bateria.** O aparelho funciona offline com cache próprio e desliga o Wi-Fi em repouso para durar mais.
- **Configuração pelo navegador.** Um painel web (PWA) define o que aparece, em que layout e com quais fontes de dados.
- **Hardware que já existe.** Um Kindle antigo que está na gaveta vira um display de parede.

## Como funciona

```mermaid
flowchart LR
    Fontes["Fontes<br/>(agenda, fotos, tempo, avisos)"] --> Servidor
    Painel["Painel web (PWA)"] --> Servidor
    Servidor["Servidor<br/>(TypeScript, SQLite, MCP)"] -->|"pacote binário, offline"| Kindle["Kindle<br/>(cliente C/C++)"]
    Kindle -->|"telemetria e eventos"| Servidor
```

- **Cliente no Kindle:** app nativo em C/C++, iniciado por um wrapper Kindlet ou pelo menu KUAL. Renderiza a tela em 16 tons de cinza e atualiza só a região que mudou.
- **Servidor:** processa as fontes de dados, renderiza as imagens e decide quando o aparelho acorda. Roda em Docker.
- **Painel web:** gerencia aparelhos, layouts, fotos e permissões.

## Estado atual

Projeto em desenvolvimento. Partes verificadas no hardware e partes apenas compiladas:

| Parte | Situação |
| --- | --- |
| Kindle 4 Black (`B023`) | Cliente nativo e pacote `.azw2` verificados no aparelho. Sincronização por SSH funcionando. |
| Kindle 3 (K3) | Perfil compilado para ARM. Não verificado em aparelho. |
| Servidor e painel web | Implementados e cobertos por testes automatizados. |
| Integrações | Google Agenda, Google Fotos, iCal e Immich implementados. Veja [product-overview](docs/product-overview.md) para o escopo de cada uma. |

Os limites dos testes e o que ainda falta verificar estão em [docs/testing-k4.md](docs/testing-k4.md).

## Começar

### Requisitos

- **Para testar sem hardware:** Node.js 22.6 ou superior.
- **Para rodar o servidor:** Docker.
- **Para o aparelho:** um Kindle com suporte a jailbreak e KUAL, como o Kindle 4 Black. Você é responsável por seguir as leis e as condições de uso do seu aparelho.

### Demonstração no computador

Gera dados sintéticos para ver o aparelho e o painel funcionando, sem configurar nada:

```bash
cd server
npm ci
npm run demo
```

A saída fica em `server/demo/`.

### Servidor com Docker

```bash
cd server
export PUBLIC_BASE_URL=https://seu-dominio.exemplo
export BETTER_AUTH_SECRET=$(openssl rand -base64 48)
docker compose up -d --build
```

O compose exige `PUBLIC_BASE_URL` (com `https://`) e `BETTER_AUTH_SECRET` (mínimo de 32 caracteres). Os demais parâmetros, como integrações com Google, SmartThings e fotos locais, são opcionais. A lista completa de variáveis, somente com nomes, está em [CLAUDE.md](CLAUDE.md#variáveis-de-ambiente--configuração-apenas-nomes).

## Documentação

- [docs/product-overview.md](docs/product-overview.md): visão do produto, arquitetura e decisões de design.
- [docs/specs/README.md](docs/specs/README.md): especificações de cada parte do sistema, com requisitos e critérios de aceite.
- [docs/adr/](docs/adr/): decisões de arquitetura registradas.
- [docs/testing-k4.md](docs/testing-k4.md): como testar em simulador e no aparelho.
- [docs/sot/kindl4g-device.md](docs/sot/kindl4g-device.md): fatos verificados do hardware de referência.
- [docs/estudos/README.md](docs/estudos/README.md): estudos visuais e imagens conceito.
- [docs/README.md](docs/README.md): índice completo.

## Contribuir

Antes de mudar uma área, leia a especificação correspondente em [docs/specs/README.md](docs/specs/README.md). Mudanças de comportamento atualizam a especificação antes do código, e decisões de arquitetura ficam registradas em [docs/adr/](docs/adr/).

## Licença

MIT. Veja [LICENSE](LICENSE).
