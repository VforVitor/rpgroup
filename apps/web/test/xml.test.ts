import { describe, expect, it } from 'vitest';
import { attribute, attributeNS, elementsByName, parseXml, textContent, XmlError } from '../src/xml.ts';

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

describe('parseXml', () => {
  it('lê elementos, atributos com aspas simples ou duplas, texto e elementos vazios', () => {
    const root = parseXml(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<a x="1" y='dois'><b>oi</b><c/><b>tchau</b></a>`);
    expect(root.name).toBe('a');
    expect(attribute(root, 'x')).toBe('1');
    expect(attribute(root, 'y')).toBe('dois');
    expect(attribute(root, 'z')).toBeNull();
    expect(elementsByName(root, 'b').map(textContent)).toEqual(['oi', 'tchau']);
    expect(elementsByName(root, 'c')).toHaveLength(1);
    expect(textContent(root)).toBe('oitchau');
  });

  it('aceita o BOM, espaços em volta da raiz e espaços dentro das tags', () => {
    const root = parseXml('﻿\n  <a  x = "1"\n>t</a >\n');
    expect(attribute(root, 'x')).toBe('1');
    expect(textContent(root)).toBe('t');
  });

  it('troca entidades e referências numéricas, no texto e nos atributos', () => {
    const root = parseXml(`<a v="&quot;x&quot; &amp; &apos;y&apos;">&lt;b&gt; &amp; &#65;&#x42;&#x1F600;</a>`);
    expect(attribute(root, 'v')).toBe(`"x" & 'y'`);
    expect(textContent(root)).toBe('<b> & AB😀');
  });

  it('lê CDATA como texto, sem trocar entidades, e ignora comentários e instruções', () => {
    const root = parseXml('<a><!-- nota <b>x</b> --><?pi algo?><![CDATA[<b>&amp;</b>]]>fim</a>');
    expect(elementsByName(root, 'b')).toEqual([]);
    expect(textContent(root)).toBe('<b>&amp;</b>fim');
  });

  it('acha os elementos em qualquer nível, na ordem do documento, o próprio incluído', () => {
    const root = parseXml('<t><x><t>1</t><y><t>2</t></y></x><t>3</t></t>');
    expect(elementsByName(root, 't').map(textContent)).toEqual(['123', '1', '2', '3']);
  });

  it('lê um atributo pelo namespace, qualquer que seja o prefixo, inclusive declarado num elemento de fora', () => {
    const root = parseXml(`<w xmlns="main" xmlns:rel="${R}"><s rel:id="rId1" id="outro"/><s xmlns:r="outro" r:id="rId9" rel:id="rId2"/><s xmlns:i="${R}" id="sem-prefixo"/></w>`);
    const [first, second, third] = elementsByName(root, 's');
    expect(first && attributeNS(first, R, 'id')).toBe('rId1');
    // Um prefixo declarado no próprio elemento não apaga os herdados.
    expect(second && attributeNS(second, R, 'id')).toBe('rId2');
    // Atributo sem prefixo não tem namespace.
    expect(third && attributeNS(third, R, 'id')).toBeNull();
    expect(root.namespaces.get('')).toBe('main');
    expect(first && attributeNS(first, 'main', 'id')).toBeNull();
  });

  it('um namespace declarado dentro não vaza para fora', () => {
    const root = parseXml(`<w><s xmlns:r="${R}" r:id="1"/><s r:id="2"/></w>`);
    expect(elementsByName(root, 's').map((s) => attributeNS(s, R, 'id'))).toEqual(['1', null]);
    expect(root.namespaces.has('r')).toBe(false);
  });

  it.each([
    ['vazio', ''],
    ['só espaços', '   '],
    ['sem fechar', '<a><b></b>'],
    ['fechamento trocado', '<a><b></a></b>'],
    ['fechamento sem abertura', '<a></a></b>'],
    ['fechamento malformado', '<a></a x>'],
    ['duas raízes', '<a/><b/>'],
    ['texto fora da raiz', 'oi<a/>'],
    ['texto depois da raiz', '<a/>oi'],
    ['tag sem fim', '<a x="1"'],
    ['atributo sem valor', '<a x/>'],
    ['atributo sem aspas', '<a x=1/>'],
    ['aspas sem fechar', '<a x="1/>'],
    ['atributo repetido', '<a x="1" x="2"/>'],
    ['atributos colados', '<a x="1"y="2"/>'],
    ['"<" num atributo', '<a x="<"/>'],
    ['nome vazio', '< x="1"/>'],
    ['fechamento com barra', '<a><b></b/></a>'],
    ['atributo sem "="', '<a x""1"/>'],
    ['aspas trocadas por outro caractere', '<a x=1 y=1/>'],
    ['referência sem ";"', '<a>&#65</a>'],
    ['declaração dentro do elemento', '<a><!x/></a>'],
    ['"&" solto', '<a>a & b</a>'],
    ['entidade desconhecida', '<a>&nbsp;</a>'],
    ['referência numérica zero', '<a>&#0;</a>'],
    ['referência acima do Unicode', '<a>&#x110000;</a>'],
    ['referência com letras', '<a>&#12a;</a>'],
    ['referência hexadecimal vazia', '<a>&#x;</a>'],
    ['comentário sem fim', '<a><!-- x</a>'],
    ['CDATA sem fim', '<a><![CDATA[x</a>'],
    ['CDATA fora da raiz', '<![CDATA[x]]><a/>'],
    ['instrução sem fim', '<?xml <a/>'],
    ['DOCTYPE', '<!DOCTYPE a [<!ENTITY e "x">]><a>&e;</a>'],
  ])('recusa: %s', (_case, text) => {
    expect(() => parseXml(text)).toThrow(XmlError);
  });

  it('recusa aninhamento fundo demais, sem estourar a pilha', () => {
    expect(() => parseXml('<a>'.repeat(257) + '</a>'.repeat(257))).toThrow(XmlError);
    expect(textContent(parseXml('<a>'.repeat(256) + 'x' + '</a>'.repeat(256)))).toBe('x');
  });

  it('não cria nada do navegador: o resultado é só dado', () => {
    const root = parseXml('<html><img src="x" onerror="alert(1)"/><script>alert(2)</script></html>');
    expect(JSON.parse(JSON.stringify(root, (_k, v: unknown) => (v instanceof Map ? (Object.fromEntries(v as Map<string, string>) as unknown) : v)))).toEqual({
      name: 'html',
      attributes: {},
      namespaces: {},
      children: [
        { name: 'img', attributes: { src: 'x', onerror: 'alert(1)' }, namespaces: {}, children: [] },
        { name: 'script', attributes: {}, namespaces: {}, children: ['alert(2)'] },
      ],
    });
  });
});
