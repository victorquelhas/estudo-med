import { describe, expect, it } from "vitest";
import * as repo from "../src/db/repo";
import * as ag from "../src/db/agenda";
import { eventosEntre, linkDaAgenda } from "../src/agenda/ics";
import { bancoDeTeste } from "./banco-teste";

const ICS = `BEGIN:VCALENDAR
BEGIN:VEVENT
UID:pneumo
SUMMARY:Aula de Pneumologia
LOCATION:Sala 3\\, prédio B
DTSTART;TZID=America/Sao_Paulo:20261207T080000
DTEND;TZID=America/Sao_Paulo:20261207T100000
RRULE:FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261231T000000Z
EXDATE;TZID=America/Sao_Paulo:20261209T080000
END:VEVENT
BEGIN:VEVENT
UID:pneumo
RECURRENCE-ID;TZID=America/Sao_Paulo:20261214T080000
SUMMARY:Aula de Pneumologia (remarcada)
DTSTART;TZID=America/Sao_Paulo:20261214T140000
DTEND;TZID=America/Sao_Paulo:20261214T160000
END:VEVENT
BEGIN:VEVENT
UID:prova
SUMMARY:Prova de Clínica
DTSTART;VALUE=DATE:20261211
DTEND;VALUE=DATE:20261212
END:VEVENT
END:VCALENDAR`;

describe("Google Agenda (iCal)", () => {
  it("expande a repetição semanal, respeita exceção, remarcação e fuso", () => {
    const evs = eventosEntre(ICS, new Date("2026-12-07T00:00:00Z"), new Date("2026-12-15T00:00:00Z"));
    expect(evs.map((e) => [e.titulo, e.inicio.toISOString()])).toEqual([
      ["Aula de Pneumologia", "2026-12-07T11:00:00.000Z"],      // 08:00 em São Paulo
      ["Prova de Clínica", new Date(2026, 11, 11).toISOString()], // dia inteiro
      ["Aula de Pneumologia (remarcada)", "2026-12-14T17:00:00.000Z"],
    ]);
    expect(evs[0].local).toBe("Sala 3, prédio B");
    expect(evs[1].diaInteiro).toBe(true);
  });
  it("aceita o link webcal", () => {
    expect(linkDaAgenda(" webcal://calendar.google.com/x/basic.ics ")).toBe("https://calendar.google.com/x/basic.ics");
  });
  it("liga o evento à matéria pelo nome", () => {
    expect(ag.materiaDoEvento("Aula de Pneumologia - Sala 3", [{ nome: "PNEUMOLOGIA" }, { nome: "Clínica Médica I" }])).toBe("PNEUMOLOGIA");
    expect(ag.materiaDoEvento("Reunião", [{ nome: "PNEUMOLOGIA" }])).toBeNull();
  });
});

describe("horários cadastrados", () => {
  it("aula semanal e avulsa aparecem nos dias certos, e o assunto do plano vai junto", async () => {
    const db = bancoDeTeste();
    const s = await repo.criarSemestre(db, "2027.1");
    const m = await repo.criarMateria(db, s, "Pneumologia", null);
    await ag.criarHorario(db, { semestre_id: s, materia_id: m, titulo: null, dia_semana: 1, data: null, inicio: "8:00", fim: "10:00", local: "Sala 3" });
    await ag.criarHorario(db, { semestre_id: s, materia_id: null, titulo: "Monitoria", dia_semana: null, data: "2026-12-10", inicio: "18:30", fim: null, local: null });
    await expect(ag.criarHorario(db, { semestre_id: s, materia_id: m, titulo: null, dia_semana: 1, data: null, inicio: "8h", fim: null, local: null })).rejects.toThrow();
    const hs = await ag.listarHorarios(db, s);
    const de = new Date(2026, 11, 7, 7, 0); // segunda, 07:00
    const ate = new Date(2026, 11, 14, 23, 59);
    const prox = ag.horariosEntre(hs, de, ate);
    expect(prox.map((p) => [p.titulo, p.quando.getDate(), p.quando.getHours()])).toEqual([["Pneumologia", 7, 8], ["Monitoria", 10, 18], ["Pneumologia", 14, 8]]);
    const plano = [{ quando: new Date(2026, 11, 7), temHora: false, fim: null, titulo: "Asma", materia: "Pneumologia", local: null, origem: "plano" as const }];
    const tudo = ag.juntarProximas(prox, [], plano);
    expect(tudo[0].titulo).toBe("Asma");
    expect(tudo).toHaveLength(3);
  });
});
