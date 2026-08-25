import { buildCsvContent, escapeCsvCell, sanitizeFileName } from '../utils/exportFile';

describe('exportFile - buildCsvContent', () => {
  test('表头与数据行按逗号拼接，逐行换行', () => {
    const csv = buildCsvContent(
      ['排名', '姓名'],
      [
        ['1', '张三'],
        ['2', '李四'],
      ]
    );

    expect(csv).toBe('"排名","姓名"\n"1","张三"\n"2","李四"');
  });

  test('单元格内双引号转义为两个双引号', () => {
    expect(escapeCsvCell('他说"你好"')).toBe('"他说""你好"""');
  });

  test('非字符串单元格先转为字符串', () => {
    expect(escapeCsvCell(123)).toBe('"123"');
    expect(escapeCsvCell(null)).toBe('"null"');
    expect(escapeCsvCell(undefined)).toBe('"undefined"');
  });
});

describe('exportFile - sanitizeFileName', () => {
  test('替换 Windows 文件名非法字符为下划线', () => {
    expect(sanitizeFileName('a/b\\c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j');
  });

  test('普通文件名保持不变', () => {
    expect(sanitizeFileName('期末考试A卷')).toBe('期末考试A卷');
  });
});
