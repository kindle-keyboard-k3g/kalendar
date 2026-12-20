# Spec: Pareamento e implantação do Kalendar

- **Status:** `approved` (2026-12-19)
- **Plano:** [plan.md](plan.md)
- **Referências:** [Contrato de sincronização](../device-sync/spec.md) · [Índice](../README.md)

## Contexto e objetivo

Um Kindle novo ou sem credencial precisa se vincular a uma conta do Kalendar sem login no aparelho. O aparelho mostra um código; uma pessoa autorizada confirma o código na PWA em outro navegador. Depois do vínculo, o aparelho guarda uma credencial própria e continua exibindo a última publicação válida quando estiver offline.

## Requisitos

1. **Código de pareamento:** o aparelho solicita um código e o exibe com endereço do painel, código de oito caracteres em dois grupos e validade.
2. **Aprovação na PWA:** a pessoa autorizada confirma ou recusa o código presente. Pode dar nome a um aparelho novo ou escolher um aparelho já cadastrado na própria conta para renovar o vínculo.
3. **Credencial única:** só o aparelho resgata a credencial individual de sincronização, uma vez.
4. **Entrada na conta:** o usuário cadastrado entra com o mesmo e-mail verificado do Google. O cadastro público é fechado.
5. **Integrações de conteúdo:** leitura da agenda principal e das imagens escolhidas no Google Fotos Picker, com atualização em horário de São Paulo.
6. **Implantação:** publicação no Dokploy, com validação de saúde, pareamento, revisão aplicada e telas no K4B.

## Critérios de aceitação

1. **Tela do aparelho:** sem credencial, o aparelho mostra o endereço HTTPS do painel, o código e a validade. O botão Home volta à biblioteca.
2. **Consulta do código:** segue a [RFC 8628](https://www.rfc-editor.org/rfc/rfc8628), com intervalo mínimo de `5 s`, espera progressiva em falhas e encerramento em `10 min`, recusa ou expiração.
3. **Autorização:** só a conta do administrador autoriza o código. Código usado, expirado ou de conta diferente não autoriza o cliente.
4. **Credencial:** o aparelho nunca recebe sessão administrativa nem credencial Google. A credencial anterior deixa de funcionar na renovação. A revogação no painel impede novo acesso.
5. **Segredos fora de logs:** logs, histórico e caches HTTP não guardam códigos nem tokens.
6. **Conteúdo preservado:** cartões manuais e fotos já importadas são preservados em uma sincronização.
7. **Sem dados inventados:** sem eventos na agenda, nenhum compromisso é criado no painel.
8. **Implantação verificada:** saúde do serviço, pareamento, revisão aplicada, agenda, aniversários, semana, fim de semana, fotos, botões e framebuffer conferidos no K4B.

## Casos de borda

- Código expirado durante a aprovação: o aparelho recebe a expiração e volta ao estado sem credencial.
- Recusa explícita: o aparelho mostra a recusa e mantém o último conteúdo válido.
- Resgate concorrente do mesmo código: apenas um resgate tem sucesso.
- Conta Google diferente do e-mail cadastrado: cadastro negado, sem criar conta nova.
- Aparelho offline depois do vínculo: exibe a última publicação válida.

## Fora de escopo

- Provisionamento de Wi-Fi no aparelho.
- Alteração de firmware.
- Acesso irrestrito à biblioteca Google Fotos.
- Publicação de dados pessoais fora do painel.
- Alteração de livros no aparelho.
