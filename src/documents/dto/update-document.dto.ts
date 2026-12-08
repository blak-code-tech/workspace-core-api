import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class UpdateDocumentDto {
  @ApiProperty({ example: 'Document Title' })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiPropertyOptional({ example: 'Document Content' })
  @IsString()
  @IsOptional()
  content?: string;

  @ApiProperty({ example: 'projectId' })
  @IsString()
  @IsNotEmpty()
  projectId: string;
}
