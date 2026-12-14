import { describe, expect, it } from "vitest";
import * as repo from "../src/db/repo";
import * as f from "../src/db/flashcards";
import { enunciadoGrifado, faixasDeGrifo, inicioDaPergunta, limparEnunciado, perguntaNegativa, precisaDasAlternativas } from "../src/flashcards/grifos";
import { htmlDoEditor } from "../src/flashcards/html";
import { bancoDeTeste } from "./banco-teste";

const grifos = (t: string) => faixasDeGrifo(t).map(([a, b]) => t.slice(a, b));

describe("grifos do enunciado", () => {
  it("grifa idade, comorbidade, tempo de evolução, sinais vitais e uso de remédio", () => {
    const t = "O médico atende uma paciente com 45 anos, diabética, com dor perianal há três dias. Estava em uso de analgésico e anti-inflamatório, sem melhora. FC = 132 bpm; pressão arterial sistólica = 60 mmHg. Qual a conduta?";
    expect(grifos(t)).toEqual(["45 anos", "diabética", "há três dias", "em uso de analgésico e anti-inflamatório", "FC = 132 bpm", "pressão arterial sistólica = 60 mmHg"]);
  });

  it("idade gestacional, carga tabágica e exames com unidade", () => {
    expect(grifos("Gestante, primigesta, 39 semanas e 2 dias, glicemia de jejum de 140 mg/dl.")).toEqual(["Gestante", "primigesta", "39 semanas e 2 dias", "glicemia de jejum de 140 mg/dl"]);
    expect(grifos("Oswaldo, 66 anos de idade, fumante (carga tabágica = 92 maços/ano).")).toEqual(["66 anos de idade", "fumante", "carga tabágica = 92 maços/ano"]);
  });

  it("não corta palavra no meio de um trecho longo", () => {
    const [g] = grifos("Homem portador de insuficiência cardíaca com fração de ejeção de 22% decorrente de miocardiopatia chagásica crônica.");
    expect(g).toMatch(/^portador de insuficiência cardíaca/);
    expect(g).toMatch(/\S$/);
    expect("Homem portador de insuficiência cardíaca com fração de ejeção de 22% decorrente de miocardiopatia chagásica crônica.").toContain(`${g} `);
  });

  it("a pergunta é a última frase, mesmo com abreviação no meio", () => {
    const t = "Paciente de 66 anos. Os achados do Sr. Oswaldo que sugerem DPOC são:";
    expect(t.slice(inicioDaPergunta(t))).toBe("Os achados do Sr. Oswaldo que sugerem DPOC são:");
    expect(inicioDaPergunta("Qual a droga de escolha na eclâmpsia?")).toBe(0);
    expect(enunciadoGrifado("Homem de 22 anos com dor. Qual o diagnóstico?")).toBe("Homem de <mark>22 anos</mark> com dor. <b>Qual o diagnóstico?</b>");
  });

  it("limpa o que sobra do PDF e escapa HTML", () => {
    expect(limparEnunciado("anti- inflamatório , assinale a incorreta .")).toBe("anti-inflamatório, assinale a incorreta.");
    expect(enunciadoGrifado("<b>x</b>")).toBe("&lt;b&gt;x&lt;/b&gt;");
  });

  it("sabe quando a pergunta depende das alternativas", () => {
    const alts = [{ texto: "Sobrevida." }, { texto: "Perda sanguínea." }];
    expect(precisaDasAlternativas("Homem de 22 anos. Tal protocolo está associado a aumento de:", alts)).toBe(false);
    expect(precisaDasAlternativas("Sobre a asma, assinale a alternativa correta.", alts)).toBe(true);
    expect(precisaDasAlternativas("I. Um. II. Dois. Quais estão corretas?", [{ texto: "Apenas I." }, { texto: "I e II." }])).toBe(true);
    expect(precisaDasAlternativas("Qual a conduta?", [{ texto: "I, II e III, apenas." }])).toBe(true);
    expect(precisaDasAlternativas("Qual a causa?", [{ texto: "IC descompensada" }])).toBe(false);
    expect(perguntaNegativa("São indicações de cesárea, EXCETO:")).toBe(true);
    expect(perguntaNegativa("Qual a conduta correta?")).toBe(false);
  });
});

describe("baralho dos cards de erro por modo", () => {
  const erro = { ref: "500001", enunciado: "Qual a droga?", banca: null, ano: null, caminho: "Obstetrícia › Eclâmpsia",
    alternativas: [{ letra: "A", texto: "Hidralazina" }, { letra: "B", texto: "Sulfato de magnésio" }], gabarito: "B", resposta: "A" };
  const baralhoDoCard = async (db: ReturnType<typeof bancoDeTeste>, id: number | null) =>
    (await db.select<{ nome: string }>("SELECT b.nome FROM cards c JOIN baralhos b ON b.id = c.baralho_id WHERE c.id = ?", [id]))[0]?.nome;

  it("no modo semestre vai para o baralho do semestre atual, e cada semestre tem o seu", async () => {
    const db = bancoDeTeste();
    const s1 = await repo.criarSemestre(db, "2026.1");
    const s2 = await repo.criarSemestre(db, "2026.2");
    await repo.salvarAjustes(db, { modo: "semestre" });
    await repo.definirSemestreAtual(db, s1);
    const id1 = await f.criarCardDoErro(db, erro);
    expect(await baralhoDoCard(db, id1)).toBe("2026.1::Erros de questões");
    expect(await f.criarCardDoErro(db, erro)).toBeNull();          // não duplica no mesmo semestre
    // Outro semestre: o erro entra no baralho dele, sem mexer no do semestre anterior.
    await repo.definirSemestreAtual(db, s2);
    const id2 = await f.criarCardDoErro(db, erro);
    expect(await baralhoDoCard(db, id2)).toBe("2026.2::Erros de questões");
    expect(await baralhoDoCard(db, id1)).toBe("2026.1::Erros de questões");
    // Nada foi para o baralho geral da residência.
    expect((await f.listarBaralhos(db)).map((b) => b.nome)).not.toContain("Erros de questões");
  });

  it("no treino para a residência vai para o baralho geral", async () => {
    const db = bancoDeTeste();
    await repo.criarSemestre(db, "2026.1");
    await repo.salvarAjustes(db, { modo: "treino" });
    expect(await baralhoDoCard(db, await f.criarCardDoErro(db, erro))).toBe("Erros de questões");
  });
});

describe("atualizar cards de erro antigos", () => {
  const antigo = { frente: "<b>Eclâmpsia</b> <span>(USP 2023)</span><br>Qual a droga?<br><br><b>Resposta:</b> {{c1::Sulfato de magnésio}}", verso: "Você marcou A) Hidralazina", origem: "erro" as const, questaoRef: "600001" };
  const questao = { ref: "600001", enunciado: "Gestante de 30 anos em convulsão. Qual a droga?", banca: "USP", ano: 2023, gabarito: "B",
    alternativas: [{ letra: "A", texto: "Hidralazina" }, { letra: "B", texto: "Sulfato de magnésio" }], comentarios: ["O sulfato previne a convulsão."] };

  it("refaz no padrão novo mantendo a agenda, e deixa de fora os editados e os sem questão", async () => {
    const db = bancoDeTeste();
    const b = await f.criarBaralho(db, "Erros de questões", "erros");
    const [id] = await f.criarCards(db, b, antigo);
    await f.responder(db, id, 3, new Date("2026-12-01T10:00:00Z"));
    const [antes] = await db.select<f.Card>("SELECT * FROM cards WHERE id = ?", [id]);
    await f.criarCards(db, b, { ...antigo, questaoRef: "sumiu" });
    await f.criarCards(db, b, { frente: "Card que eu reescrevi", verso: "à mão", origem: "erro", questaoRef: "600001" });
    expect(await f.contarErrosAntigos(db)).toBe(2);

    const r = await f.migrarCardsDeErro(db, async (ref) => (ref === "600001" ? questao : null));
    expect(r).toEqual({ atualizados: 1, semQuestao: 1 });
    const [depois] = await db.select<f.Card>("SELECT * FROM cards WHERE id = ?", [id]);
    expect(depois).toMatchObject({ tipo: "basico", fsrs: antes.fsrs, vence_em: antes.vence_em });
    expect(depois.frente).toContain("<b>Eclâmpsia</b>");
    expect(depois.frente).toContain("<mark>Gestante</mark>");
    expect(depois.verso).toContain("<b>Resposta:</b> Sulfato de magnésio");
    expect(depois.verso).not.toContain("Você marcou");
    expect(await db.select("SELECT id FROM cards WHERE frente = 'Card que eu reescrevi'")).toHaveLength(1);
    expect(await f.contarErrosAntigos(db)).toBe(1);
  });
});

describe("editor de cards", () => {
  it("guarda o HTML do campo formatado no formato do card", () => {
    expect(htmlDoEditor('Texto <b>forte</b>&nbsp;<img data-midia="paste-1.png" src="blob:abc" alt="x"><div>linha 2</div>')).toBe('Texto <b>forte</b> <img src="paste-1.png"><br>linha 2');
    expect(htmlDoEditor("<br>{{c1::sulfato}}<br><br>")).toBe("{{c1::sulfato}}");
  });
});
