# Ideias para depois

Coisas combinadas para o futuro, ainda sem data. Cada item diz o que é, por que importa e o que falta decidir.

## Cards "do ponto" gerados por Claude a partir dos erros

**Hoje:** o card de erro segue o padrão Osler, montado por regras, sem IA. A frente é o enunciado limpo, com os
dados que decidem a questão grifados (idade, comorbidade, tempo de evolução, sinais vitais, uso de remédio) e a
pergunta em negrito. O verso é só a resposta certa, seguida do comentário da questão com a fonte, quando houver.
Veja `cardDoErro` em `src/db/flashcards.ts` e as regras de grifo em `src/flashcards/grifos.ts`.

**Depois:** além do card Osler, um ou dois cards curtos sobre a **lacuna** que o erro revelou, no estilo do baralho
modelo (tópico em negrito, um fato por card, lacuna `[...]`, resposta em negrito, explicação curta e fonte). Exemplo:
errar "anel vaginal na enxaqueca com aura" vira o card "Enxaqueca **com aura**: contraceptivo com estrogênio é
{{c1::contraindicado (categoria 4 da OMS)}}".

Dois caminhos possíveis:

1. **API paga, dentro do app.** O usuário põe a própria chave da API da Anthropic nos Ajustes; ao errar (ou no fim da
   sessão) o app manda enunciado, alternativas, gabarito, comentário e a alternativa marcada, e recebe os cards prontos.
   - Prós: imediato, sem sair do app.
   - Contras: custo por uso (pequeno, mas existe), precisa de internet, a chave fica guardada no Mac.
   - A decidir: modelo, limite de gasto por mês, revisar os cards antes de entrar no baralho ou não.
2. **Fila de erros no Google Drive, processada pelo plano do usuário.** O app grava os erros do dia num arquivo
   (JSON) numa pasta do Drive; uma tarefa agendada no Claude (com a skill de flashcards) lê a fila, gera os cards
   e devolve um `.apkg` ou um JSON que o app importa sozinho na próxima abertura.
   - Prós: sem custo extra além do plano; os cards podem usar as apostilas do usuário como contexto.
   - Contras: não é na hora (sai no dia seguinte), depende da tarefa agendada rodar.
   - A decidir: formato da fila, onde o app procura o resultado, como evitar card repetido (usar `questao_ref`).

Nos dois casos o card gerado entra com `origem = 'erro'` e o mesmo `questao_ref`, no baralho de erros do modo em
que a questão foi feita (o do semestre, no modo semestre; o geral, no treino para a residência).
