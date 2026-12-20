# Pareamento e implantação do Kalendar

Status **approved** · [Plano](plan.md) · [Índice](../README.md)

O primeiro uso em uma rede Wi-Fi já configurada vincula um Kindle à família. O administrador autoriza a solicitação em outro navegador. O aparelho continua compartilhado e conserva a última publicação quando estiver offline.

## Aceitação

1. O Kindle sem credencial mostra o endereço do painel HTTPS, um código de oito caracteres em dois grupos e a validade. O botão Home volta à biblioteca. A consulta segue a [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628), com intervalo mínimo de 5 s, espera progressiva em falhas e encerramento em 10 min, recusa ou expiração.
2. Na PWA, o administrador confirma ou recusa o código do aparelho presente. Pode dar nome a um novo Kindle ou escolher explicitamente um cadastro da própria família para renovar o vínculo preservando as telas. Erros, códigos usados ou expirados e tentativas fora da família não autorizam o cliente.
3. Só o aparelho pode resgatar uma vez a credencial individual de [sincronização](../device-sync/spec.md). O aparelho nunca recebe uma sessão administrativa ou credencial Google. A credencial anterior deixa de funcionar na renovação. A revogação no painel impede novo acesso. Logs, histórico e caches HTTP não guardam códigos ou tokens.
4. O usuário já cadastrado entra com o mesmo e-mail verificado do Google. Cadastro público fechado. Permissões de leitura para a Agenda principal e as imagens escolhidas no Google Fotos Picker. A agenda é atualizada em horário de São Paulo. Preservar cartões manuais e fotos já importadas.
5. Publicar no Dokploy em `https://k4.konexaplatform.xyz`, manter o volume e o segredo do Better Auth, rotacionar o segredo OAuth exposto e validar saúde, pareamento, revisão aplicada, agenda, aniversários, semana, fim de semana, fotos, botões e framebuffer no K4B. Não inventar compromissos quando não há eventos.

## Limites

Sem provisionamento de Wi-Fi, alteração de firmware, acesso irrestrito à biblioteca Google Fotos, publicação de dados familiares fora do painel ou alteração de livros. Uma autorização negada mantém o último conteúdo local válido.
