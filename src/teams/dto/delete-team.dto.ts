import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsUUID } from 'class-validator';

export class DeleteTeamDto {
  @ApiProperty({ example: 'Team ID' })
  @IsUUID()
  @IsNotEmpty()
  teamId: string;
}
