# Plano de pareamento e implantação

Status **approved** · [Especificação](spec.md) · [Índice](../README.md)

1. Exercitar o fluxo HTTP com SQLite temporário, login Better Auth, família isolada, expiração, recusa, limitação de frequência, resgate concorrente e revogação. Usar o plugin Device Authorization do Better Auth e seu `redeemDeviceCode`. Desabilitar o resgate de sessão genérica pela rede. Adicionar migração Prisma sem apagar dados.
2. Adicionar aprovação em **Aparelhos e Família**, manter provisionamento manual, verificar PWA desktop e móvel. Homologar entrada Google para usuários existentes, permissões e sincronização dos provedores por aparelho.
3. Reutilizar o transporte TLS, o parser JSON e a HAL do cliente. Validar no simulador a leitura da tela de pareamento e o armazenamento atômico da credencial separado do cache do usuário. Executar CTest, QEMU e o fluxo da PWA com credenciais sintéticas.
4. Validar as APIs com Google Cloud CLI e o cliente Web no Console. Atualizar o ambiente do stack Kalendar. Conferir e salvar cópia consistente do SQLite no NAS antes da migração, criar imagem versionada, executar `env-check`, `deploy --dry-run`, `deploy` e `status` do Dokploy.
5. Instalar por SSH com verificação de integridade e retorno à versão anterior disponível. Aprovar no navegador, conectar Agenda e Picker, conferir as telas, a telemetria da revisão, o uso offline e o retorno pela tecla Home. Deixar o painel em execução.

## Foco da revisão

Verificar isolamento de famílias, revogação, armazenamento do token, ausência de sessão privilegiada, cache de outra revisão/aparelho, acessibilidade, horário local e persistência após reinício.
